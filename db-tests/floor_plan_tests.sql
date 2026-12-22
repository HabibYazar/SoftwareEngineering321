-- =============================================================================
-- HMS Community | acceptance tests for V28: walls and doors in the floor plan (US-26)
-- Requirements: SRS FR-26.9, DR-26.2 and DR-26.4
-- Run against a database migrated to V28 or later (without db/seed), as the migration owner:
--     psql -X -v ON_ERROR_STOP=1 -f db-tests/floor_plan_tests.sql
-- Scenarios run as the backend role hms_app. Each scenario is undone after it runs.
-- Everything runs in ONE transaction that is rolled back at the end (no test data kept).
-- =============================================================================
\set ON_ERROR_STOP 1
\pset pager off
\pset tuples_only on
\pset footer off
BEGIN;

CREATE SCHEMA fp_test;
CREATE TABLE fp_test.results (n serial PRIMARY KEY, story text, label text, passed boolean, info text);
CREATE TABLE fp_test.ids (k text PRIMARY KEY, v uuid);

CREATE FUNCTION fp_test.ok(p_story text, p_label text, p_pass boolean, p_info text DEFAULT '') RETURNS void
    LANGUAGE sql AS $$ INSERT INTO fp_test.results (story, label, passed, info) VALUES (p_story, p_label, coalesce(p_pass, false), p_info) $$;

CREATE FUNCTION fp_test.id(p_key text) RETURNS uuid
    LANGUAGE sql STABLE AS $$ SELECT v FROM fp_test.ids WHERE k = p_key $$;

-- Replaces {key} placeholders with the ids of the setup.
CREATE FUNCTION fp_test.sql(p_template text) RETURNS text
    LANGUAGE plpgsql STABLE AS $$
DECLARE
    v_sql text := p_template;
    r     record;
BEGIN
    FOR r IN SELECT k, v FROM fp_test.ids LOOP
        v_sql := replace(v_sql, '{' || r.k || '}', quote_literal(r.v) || '::uuid');
    END LOOP;
    RETURN v_sql;
END $$;

-- Runs p_sql as hms_app (actor: account p_actor) and expects SQLSTATE p_state ('00000' = success).
-- On success, p_verify (run as the owner) must return true.
CREATE FUNCTION fp_test.check(p_story text, p_label text, p_sql text, p_state text, p_actor text DEFAULT 'adm',
                              p_verify text DEFAULT NULL) RETURNS void
    LANGUAGE plpgsql AS $$
DECLARE
    v_sql     text := fp_test.sql(p_sql);
    v_verify  text := fp_test.sql(p_verify);
    v_ok      boolean := true;
    v_state   text;
    v_message text;
BEGIN
    BEGIN
        PERFORM hms_set_context(fp_test.id(p_actor), NULL);
        EXECUTE 'SET LOCAL ROLE hms_app';
        EXECUTE v_sql;
        EXECUTE 'RESET ROLE';
        IF v_verify IS NOT NULL THEN
            EXECUTE v_verify INTO v_ok;
        END IF;
        RAISE EXCEPTION USING ERRCODE = 'TT000', MESSAGE = 'scenario passed, undo it';
    EXCEPTION WHEN OTHERS THEN
        GET STACKED DIAGNOSTICS v_state = RETURNED_SQLSTATE, v_message = MESSAGE_TEXT;
    END;
    EXECUTE 'RESET ROLE';
    IF v_state = 'TT000' THEN
        v_state := '00000';
        v_message := '';
    END IF;
    INSERT INTO fp_test.results (story, label, passed, info) VALUES (p_story, p_label,
        v_state = p_state AND coalesce(v_ok, false),
        format('state=%s verify=%s message=%s', v_state, v_ok, left(v_message, 300)));
END $$;

-- ---------------------------------------------------------------------------- A. schema
SELECT fp_test.ok('US-26', 'The element types are exactly the four of V26 plus WALL and DOOR',
  (SELECT string_agg(m[1], ',' ORDER BY m[1])
   FROM pg_constraint c, regexp_matches(pg_get_constraintdef(c.oid), '''([A-Z_]+)''', 'g') m
   WHERE c.conname = 'ck_map_elements_type') = 'BED,DOOR,ROOM,SPACE,WALL,ZONE');
SELECT fp_test.ok('US-26', 'The shapes are exactly the three of V26 plus LINE',
  (SELECT string_agg(m[1], ',' ORDER BY m[1])
   FROM pg_constraint c, regexp_matches(pg_get_constraintdef(c.oid), '''([A-Z_]+)''', 'g') m
   WHERE c.conname = 'ck_map_elements_shape') = 'ELLIPSE,LINE,POLYGON,RECTANGLE');
SELECT fp_test.ok('US-26', 'Every rule of facility_map_elements is validated against existing rows',
  NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'facility_map_elements'::regclass AND NOT convalidated));

-- ---------------------------------------------------------------------------- setup (trusted, synthetic)
-- One floor with a ward zone, a room with a bed, a wall (wall) and a door (door).
SELECT set_config('hms.trusted_op', 'migration', true);
DO $$
DECLARE v_staff uuid; v_acc uuid; v_ward uuid; v_floor uuid; v_room uuid; v_bed uuid; v_id uuid; r record;
BEGIN
    FOR r IN SELECT * FROM (VALUES ('adm', 'Administrator', 'Yonetici', 'a'), ('nurse', 'Nurse', 'Hemsire', 'b'),
                                   ('rec', 'Receptionist', 'Resepsiyon', 'c')) t(k, role, last, ch) LOOP
        INSERT INTO staff_members (role_id, first_name, last_name)
        SELECT id, 'Test', r.last FROM roles WHERE code = r.role RETURNING id INTO v_staff;
        INSERT INTO user_accounts (staff_member_id, username, password_hash)
        VALUES (v_staff, 'fptest.' || r.k, '$2a$10$' || repeat(r.ch, 53)) RETURNING id INTO v_acc;
        INSERT INTO fp_test.ids VALUES (r.k, v_acc);
    END LOOP;
    INSERT INTO hospital_wards (name) VALUES ('Test Plan Servisi') RETURNING id INTO v_ward;
    INSERT INTO hospital_floors (building, name, level) VALUES ('Test Plan Binasi', 'Test Kati', 1) RETURNING id INTO v_floor;
    INSERT INTO hospital_rooms (ward_id, floor_id, number) VALUES (v_ward, v_floor, '101') RETURNING id INTO v_room;
    INSERT INTO hospital_beds (ward_id, label, room_id) VALUES (v_ward, 'TP-1', v_room) RETURNING id INTO v_bed;
    INSERT INTO fp_test.ids VALUES ('ward', v_ward), ('floor', v_floor), ('room', v_room), ('bed', v_bed);
    INSERT INTO facility_map_elements (floor_id, element_type, ward_id, room_id, x, y, width, height)
    VALUES (v_floor, 'ROOM', v_ward, v_room, 4, 4, 10, 8);
    INSERT INTO facility_map_elements (floor_id, element_type, ward_id, bed_id, x, y, width, height)
    VALUES (v_floor, 'BED', v_ward, v_bed, 5, 5, 2, 4);
    INSERT INTO facility_map_elements (floor_id, element_type, shape, points, x, y, width, height)
    VALUES (v_floor, 'WALL', 'LINE', '[{"x": 20, "y": 4}, {"x": 20, "y": 16}]', 20, 4, 1, 12) RETURNING id INTO v_id;
    INSERT INTO fp_test.ids VALUES ('wall', v_id);
    INSERT INTO facility_map_elements (floor_id, element_type, shape, points, x, y, width, height)
    VALUES (v_floor, 'DOOR', 'LINE', '[{"x": 20, "y": 8}, {"x": 20, "y": 10}]', 20, 8, 1, 2) RETURNING id INTO v_id;
    INSERT INTO fp_test.ids VALUES ('door', v_id);
END $$;
SELECT set_config('hms.trusted_op', '', true);

-- Statement for one line element; %s is the type, the shape and the points.
CREATE FUNCTION fp_test.line(p_type text, p_points text, p_shape text DEFAULT 'LINE', p_extra text DEFAULT '', p_value text DEFAULT '')
RETURNS text LANGUAGE sql AS $f$
    SELECT format('INSERT INTO facility_map_elements (floor_id, element_type, shape, points, x, y, width, height%s) VALUES ({floor}, %L, %L, %s, 1, 1, 5, 1%s)',
                  p_extra, p_type, p_shape, coalesce(quote_literal(p_points) || '::jsonb', 'NULL'), p_value) $f$;

-- ---------------------------------------------------------------------------- B. drawing walls and doors (FR-26.9)
SELECT fp_test.check('US-26', 'The Administrator draws a horizontal wall that is not part of a room',
  fp_test.line('WALL', '[{"x": 1, "y": 2}, {"x": 6, "y": 2}]'), '00000', 'adm',
  $q$SELECT count(*) = 2 FROM facility_map_elements WHERE floor_id = {floor} AND element_type = 'WALL' AND room_id IS NULL$q$);
SELECT fp_test.check('US-26', 'A wall may be diagonal and use two decimals',
  fp_test.line('WALL', '[{"x": 1.25, "y": 2}, {"x": 6, "y": 7.75}]'), '00000', 'adm');
SELECT fp_test.check('US-26', 'A wall may start in the corner of the plan',
  fp_test.line('WALL', '[{"x": 0, "y": 0}, {"x": 0, "y": 5}]'), '00000', 'adm');
SELECT fp_test.check('US-26', 'The Administrator places a door without a wall behind it',
  fp_test.line('DOOR', '[{"x": 1, "y": 2}, {"x": 3, "y": 2}]'), '00000', 'adm');
SELECT fp_test.check('US-26', 'Two doors can be on the same wall',
  fp_test.line('DOOR', '[{"x": 20, "y": 12}, {"x": 20, "y": 14}]'), '00000', 'adm');
SELECT fp_test.check('US-26', 'The Administrator moves a wall',
  $q$UPDATE facility_map_elements SET points = '[{"x": 24, "y": 4}, {"x": 24, "y": 16}]', x = 24 WHERE id = {wall}$q$, '00000', 'adm',
  $q$SELECT points #>> '{0,x}' = '24' FROM facility_map_elements WHERE id = {wall}$q$);
SELECT fp_test.check('US-26', 'Removing a wall keeps the door, the room and the bed',
  $q$DELETE FROM facility_map_elements WHERE id = {wall}$q$, '00000', 'adm',
  $q$SELECT count(*) = 3 FROM facility_map_elements WHERE floor_id = {floor} AND element_type IN ('DOOR', 'ROOM', 'BED')$q$);

-- ---------------------------------------------------------------------------- C. invalid walls and doors (DR-26.4)
SELECT fp_test.check('US-26', 'A wall without points is rejected', fp_test.line('WALL', NULL), '23514');
SELECT fp_test.check('US-26', 'A wall with one point is rejected', fp_test.line('WALL', '[{"x": 1, "y": 2}]'), '23514');
SELECT fp_test.check('US-26', 'A wall with three points is rejected',
  fp_test.line('WALL', '[{"x": 1, "y": 2}, {"x": 6, "y": 2}, {"x": 6, "y": 8}]'), '23514');
SELECT fp_test.check('US-26', 'A wall of length zero is rejected', fp_test.line('WALL', '[{"x": 3, "y": 2}, {"x": 3.0, "y": 2}]'), '23514');
SELECT fp_test.check('US-26', 'A door of length zero is rejected', fp_test.line('DOOR', '[{"x": 3, "y": 2}, {"x": 3, "y": 2}]'), '23514');
SELECT fp_test.check('US-26', 'A point without y is rejected', fp_test.line('WALL', '[{"x": 1, "y": 2}, {"x": 6}]'), '23514');
SELECT fp_test.check('US-26', 'A coordinate as text is rejected', fp_test.line('WALL', '[{"x": "1", "y": 2}, {"x": 6, "y": 2}]'), '23514');
SELECT fp_test.check('US-26', 'A coordinate that is null is rejected', fp_test.line('DOOR', '[{"x": 1, "y": null}, {"x": 6, "y": 2}]'), '23514');
SELECT fp_test.check('US-26', 'A negative coordinate is rejected', fp_test.line('WALL', '[{"x": -1, "y": 2}, {"x": 6, "y": 2}]'), '23514');
SELECT fp_test.check('US-26', 'A wall as a rectangle is rejected', fp_test.line('WALL', NULL, 'RECTANGLE'), '23514');
SELECT fp_test.check('US-26', 'A door as a polygon is rejected',
  fp_test.line('DOOR', '[{"x": 1, "y": 1}, {"x": 6, "y": 1}, {"x": 6, "y": 3}]', 'POLYGON'), '23514');
SELECT fp_test.check('US-26', 'A wall has no name, so no free text can be stored with it',
  fp_test.line('WALL', '[{"x": 1, "y": 2}, {"x": 6, "y": 2}]', 'LINE', ', label', $v$, 'Duvar'$v$), '23514');
SELECT fp_test.check('US-26', 'A door has no color',
  fp_test.line('DOOR', '[{"x": 1, "y": 2}, {"x": 6, "y": 2}]', 'LINE', ', color', $v$, '#1f7a8c'$v$), '23514');
SELECT fp_test.check('US-26', 'A door has no category',
  fp_test.line('DOOR', '[{"x": 1, "y": 2}, {"x": 6, "y": 2}]', 'LINE', ', category', $v$, 'OTHER'$v$), '23514');
SELECT fp_test.check('US-26', 'A wall cannot belong to a ward',
  fp_test.line('WALL', '[{"x": 1, "y": 2}, {"x": 6, "y": 2}]', 'LINE', ', ward_id', ', {ward}'), '23514');
SELECT fp_test.check('US-26', 'A door has no rotation; its two points give the direction',
  fp_test.line('DOOR', '[{"x": 1, "y": 2}, {"x": 6, "y": 2}]', 'LINE', ', rotation', ', 90'), '23514');

-- ---------------------------------------------------------------------------- D. the other elements stay as in V26
SELECT fp_test.check('US-26', 'A space can still be a rectangle',
  fp_test.line('SPACE', NULL, 'RECTANGLE', ', category', $v$, 'CORRIDOR'$v$), '00000', 'adm');
SELECT fp_test.check('US-26', 'A zone can still be a polygon with a name and a color',
  fp_test.line('ZONE', '[{"x": 1, "y": 1}, {"x": 6, "y": 1}, {"x": 6, "y": 3}]', 'POLYGON', ', category, label, color', $v$, 'WAITING', 'Bekleme', '#1f9d8b'$v$),
  '00000', 'adm');
SELECT fp_test.check('US-26', 'A polygon with two points is still rejected',
  fp_test.line('ZONE', '[{"x": 1, "y": 1}, {"x": 6, "y": 1}]', 'POLYGON', ', category, label', $v$, 'WAITING', 'Bekleme'$v$), '23514');
SELECT fp_test.check('US-26', 'A rectangle with points is still rejected',
  fp_test.line('SPACE', '[{"x": 1, "y": 1}, {"x": 6, "y": 1}]', 'RECTANGLE', ', category', $v$, 'CORRIDOR'$v$), '23514');
SELECT fp_test.check('US-26', 'A space cannot be a line',
  fp_test.line('SPACE', '[{"x": 1, "y": 1}, {"x": 6, "y": 1}]', 'LINE', ', category', $v$, 'CORRIDOR'$v$), '23514');
SELECT fp_test.check('US-26', 'An unknown element type is rejected', fp_test.line('WINDOW', NULL, 'RECTANGLE'), '23514');

-- ---------------------------------------------------------------------------- E. permission and floor (DR-26.2)
SELECT fp_test.check('US-26', 'A nurse cannot draw a wall (HA403)', fp_test.line('WALL', '[{"x": 1, "y": 2}, {"x": 6, "y": 2}]'), 'HA403', 'nurse');
SELECT fp_test.check('US-26', 'A receptionist cannot move a door (HA403)',
  $q$UPDATE facility_map_elements SET points = '[{"x": 20, "y": 5}, {"x": 20, "y": 7}]' WHERE id = {door}$q$, 'HA403', 'rec');
SELECT fp_test.check('US-26', 'A nurse cannot remove a wall (HA403)',
  $q$DELETE FROM facility_map_elements WHERE id = {wall}$q$, 'HA403', 'nurse');
SELECT fp_test.check('US-26', 'A nurse can read the walls and doors',
  $q$DO $d$ BEGIN IF (SELECT count(*) FROM facility_map_elements WHERE element_type IN ('WALL', 'DOOR')) <> 2 THEN RAISE EXCEPTION 'not readable'; END IF; END $d$$q$,
  '00000', 'nurse');

-- ---------------------------------------------------------------------------- results
\pset tuples_only off
\echo
SELECT n, story, CASE WHEN passed THEN 'PASS' ELSE 'FAIL' END AS status, label, CASE WHEN passed THEN '' ELSE info END AS info
FROM fp_test.results ORDER BY n;
SELECT count(*) FILTER (WHERE passed) AS passed, count(*) FILTER (WHERE NOT passed) AS failed FROM fp_test.results \gset
\echo Passed: :passed  Failed: :failed
ROLLBACK;
SELECT :failed = 0 AS all_tests_passed \gset
\if :all_tests_passed
    \echo ALL TESTS PASSED
\else
    \echo SOME TESTS FAILED
    DO $$ BEGIN RAISE EXCEPTION 'floor plan tests failed'; END $$;
\endif
