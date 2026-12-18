-- =============================================================================
-- HMS Community | acceptance tests for V20: physician shifts and on-call duty (US-25)
-- Run against a database migrated to V20 or later (without db/seed), as the migration owner:
--     psql -X -v ON_ERROR_STOP=1 -f db-tests/shift_tests.sql
-- Scenarios run as the backend role hms_app. Each scenario is undone after it runs.
-- Everything runs in ONE transaction that is rolled back at the end (no test data kept).
-- Times are relative to next week's Monday 00:00 in hospital time (Europe/Istanbul).
-- =============================================================================
\set ON_ERROR_STOP 1
\pset pager off
\pset tuples_only on
\pset footer off
BEGIN;

CREATE SCHEMA sh_test;
CREATE TABLE sh_test.results (n serial PRIMARY KEY, story text, label text, passed boolean, info text);
CREATE TABLE sh_test.ids (k text PRIMARY KEY, v uuid);
CREATE TABLE sh_test.ts (k text PRIMARY KEY, v timestamptz);

CREATE FUNCTION sh_test.ok(p_story text, p_label text, p_pass boolean, p_info text DEFAULT '') RETURNS void
    LANGUAGE sql AS $$ INSERT INTO sh_test.results (story, label, passed, info) VALUES (p_story, p_label, coalesce(p_pass, false), p_info) $$;

CREATE FUNCTION sh_test.id(p_key text) RETURNS uuid
    LANGUAGE sql STABLE AS $$ SELECT v FROM sh_test.ids WHERE k = p_key $$;

-- Replaces {key} placeholders with the ids and times of the setup.
CREATE FUNCTION sh_test.sql(p_template text) RETURNS text
    LANGUAGE plpgsql STABLE AS $$
DECLARE
    v_sql text := p_template;
    r     record;
BEGIN
    FOR r IN SELECT k, v FROM sh_test.ids LOOP
        v_sql := replace(v_sql, '{' || r.k || '}', quote_literal(r.v) || '::uuid');
    END LOOP;
    FOR r IN SELECT k, v FROM sh_test.ts LOOP
        v_sql := replace(v_sql, '{' || r.k || '}', quote_literal(r.v::text) || '::timestamptz');
    END LOOP;
    RETURN v_sql;
END $$;

-- Runs p_sql as hms_app (actor: account p_actor) and expects SQLSTATE p_state ('00000' = success).
-- On success, p_verify (run as the owner) must return true.
CREATE FUNCTION sh_test.check(p_story text, p_label text, p_sql text, p_state text, p_actor text DEFAULT 'adm',
                              p_verify text DEFAULT NULL) RETURNS void
    LANGUAGE plpgsql AS $$
DECLARE
    v_sql     text := sh_test.sql(p_sql);
    v_verify  text := sh_test.sql(p_verify);
    v_ok      boolean := true;
    v_state   text;
    v_message text;
BEGIN
    BEGIN
        PERFORM hms_set_context(sh_test.id(p_actor), NULL);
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
    INSERT INTO sh_test.results (story, label, passed, info) VALUES (p_story, p_label,
        v_state = p_state AND coalesce(v_ok, false),
        format('state=%s verify=%s message=%s', v_state, v_ok, left(v_message, 300)));
END $$;

-- ---------------------------------------------------------------------------- A. schema
SELECT sh_test.ok('US-25', 'physician_shifts has start/end date-time, type and a generated duration_hours',
  (SELECT string_agg(column_name || ':' || data_type, ',' ORDER BY column_name)
     FROM information_schema.columns
    WHERE table_name = 'physician_shifts' AND column_name IN ('starts_at', 'ends_at', 'shift_type', 'duration_hours'))
  = 'duration_hours:numeric,ends_at:timestamp with time zone,shift_type:text,starts_at:timestamp with time zone'
  AND (SELECT is_generated = 'ALWAYS' FROM information_schema.columns
        WHERE table_name = 'physician_shifts' AND column_name = 'duration_hours'));
SELECT sh_test.ok('US-25', 'Error codes HB011 SHIFT_OVERLAP, HB012 SHIFT_STAFF_NOT_PHYSICIAN and END_BEFORE_START exist',
  (SELECT count(*) FROM hms_error_codes WHERE (sqlstate, name) IN (('HB011', 'SHIFT_OVERLAP'), ('HB012', 'SHIFT_STAFF_NOT_PHYSICIAN'))) = 2
  AND EXISTS (SELECT 1 FROM validation_error_codes WHERE code = 'END_BEFORE_START'));
SELECT sh_test.ok('US-03', 'Audit entity type PHYSICIAN_SHIFT exists',
  EXISTS (SELECT 1 FROM audit_entity_types WHERE code = 'PHYSICIAN_SHIFT' AND table_name = 'physician_shifts'));
SELECT sh_test.ok('NFR', 'Backend role may read and write shifts (rules are enforced by triggers)',
  has_table_privilege('hms_app', 'physician_shifts', 'SELECT,INSERT,UPDATE,DELETE'));
SELECT sh_test.ok('US-11', 'HB004 now names working hours and shifts',
  (SELECT message_en FROM hms_error_codes WHERE sqlstate = 'HB004') LIKE '%working hours and shifts%');

-- ---------------------------------------------------------------------------- setup (trusted, synthetic)
-- doc and doc2: physicians in an active department; doc works Mondays 09:00-12:00 (weekly).
SELECT set_config('hms.trusted_op', 'migration', true);
DO $$
DECLARE v_staff uuid; v_acc uuid; v_id uuid; v_dep uuid; v_base timestamptz; r record;
BEGIN
    INSERT INTO departments (name) VALUES ('Test Vardiya Bolumu') RETURNING id INTO v_dep;
    FOR r IN SELECT * FROM (VALUES ('adm', 'Administrator', 'Yonetici', 'a'), ('doc', 'Physician', 'Hekim', 'b'),
                                   ('doc2', 'Physician', 'Hekimiki', 'c'), ('nurse', 'Nurse', 'Hemsire', 'd'),
                                   ('rec', 'Receptionist', 'Resepsiyon', 'e')) t(k, role, last, ch) LOOP
        INSERT INTO staff_members (role_id, first_name, last_name)
        SELECT id, 'Test', r.last FROM roles WHERE code = r.role RETURNING id INTO v_staff;
        INSERT INTO user_accounts (staff_member_id, username, password_hash)
        VALUES (v_staff, 'shtest.' || r.k, '$2a$10$' || repeat(r.ch, 53)) RETURNING id INTO v_acc;
        INSERT INTO sh_test.ids VALUES (r.k, v_acc), (r.k || 'staff', v_staff);
        IF r.role = 'Physician' THEN
            INSERT INTO doctor_departments (staff_member_id, department_id) VALUES (v_staff, v_dep);
        END IF;
    END LOOP;
    INSERT INTO physician_working_hours (staff_member_id, day_of_week, starts_at, ends_at)
    VALUES (sh_test.id('docstaff'), 1, '09:00', '12:00');

    INSERT INTO patients (national_id, first_name, last_name, date_of_birth, gender, phone, address, condition_level)
    VALUES ('90000000113', 'Vardiya', 'Hasta', DATE '1990-01-20', 'Female', '+90 555 000 03 00', 'Test adresi', 'MILD')
    RETURNING id INTO v_id;
    INSERT INTO sh_test.ids VALUES ('pat', v_id);

    v_base := (date_trunc('week', now() AT TIME ZONE 'Europe/Istanbul') + interval '7 days') AT TIME ZONE 'Europe/Istanbul';
    INSERT INTO sh_test.ts VALUES
        ('mon00', v_base),
        ('mon08', v_base + interval '8 hours'),
        ('mon09', v_base + interval '9 hours'),
        ('mon12', v_base + interval '12 hours'),
        ('mon20', v_base + interval '20 hours'),
        ('tue00', v_base + interval '1 day'),
        ('tue03', v_base + interval '1 day 3 hours'),
        ('tue06', v_base + interval '1 day 6 hours'),
        ('tue08', v_base + interval '1 day 8 hours'),
        ('tue10', v_base + interval '1 day 10 hours'),
        ('tue14', v_base + interval '1 day 14 hours'),
        ('wed0745', v_base + interval '2 days 7 hours 45 minutes'),
        ('wed08', v_base + interval '2 days 8 hours'),
        ('thu08', v_base + interval '3 days 8 hours'),
        ('nextmon', v_base + interval '7 days');
END $$;
SELECT set_config('hms.trusted_op', '', true);

-- ---------------------------------------------------------------------------- B. one record per shift
SELECT sh_test.check('US-25', 'A 48-hour on-call duty is ONE record with duration 48.00; audited (RECORD_CREATE)',
  $q$INSERT INTO physician_shifts (staff_member_id, shift_type, starts_at, ends_at) VALUES ({docstaff}, 'ON_CALL', {mon08}, {wed08})$q$,
  '00000', 'adm',
  $q$SELECT count(*) = 1 AND min(duration_hours) = 48.00
            AND EXISTS (SELECT 1 FROM audit_log l JOIN audit_actions a ON a.id = l.action_id
                          JOIN audit_entity_types t ON t.id = l.entity_type_id
                         WHERE a.code = 'RECORD_CREATE' AND t.code = 'PHYSICIAN_SHIFT' AND l.actor_user_id = {adm})
       FROM physician_shifts WHERE staff_member_id = {docstaff}$q$);
SELECT sh_test.check('US-25', 'The weekly working hours are not touched when a multi-day shift is added',
  $q$INSERT INTO physician_shifts (staff_member_id, shift_type, starts_at, ends_at) VALUES ({docstaff}, 'ON_CALL', {mon08}, {wed08})$q$,
  '00000', 'adm',
  $q$SELECT count(*) = 1 FROM physician_working_hours WHERE staff_member_id = {docstaff}$q$);
SELECT sh_test.check('US-25', 'A 72-hour duty is allowed (no 24-hour limit)',
  $q$INSERT INTO physician_shifts (staff_member_id, shift_type, starts_at, ends_at) VALUES ({docstaff}, 'ON_CALL', {mon08}, {thu08})$q$,
  '00000', 'adm',
  $q$SELECT duration_hours = 72.00 FROM physician_shifts WHERE staff_member_id = {docstaff}$q$);
SELECT sh_test.check('US-25', 'A night shift crosses midnight (Mon 20:00 to Tue 08:00, 12 hours)',
  $q$INSERT INTO physician_shifts (staff_member_id, shift_type, starts_at, ends_at) VALUES ({docstaff}, 'NIGHT', {mon20}, {tue08})$q$,
  '00000', 'adm',
  $q$SELECT duration_hours = 12.00 FROM physician_shifts WHERE staff_member_id = {docstaff}$q$);
SELECT sh_test.check('US-25', 'An end before the start is a field error (HV001, END_BEFORE_START)',
  $q$INSERT INTO physician_shifts (staff_member_id, shift_type, starts_at, ends_at) VALUES ({docstaff}, 'DAY', {tue08}, {mon20})$q$,
  'HV001', 'adm');
SELECT sh_test.check('US-25', 'An end equal to the start is a field error (HV001)',
  $q$INSERT INTO physician_shifts (staff_member_id, shift_type, starts_at, ends_at) VALUES ({docstaff}, 'DAY', {tue08}, {tue08})$q$,
  'HV001', 'adm');
SELECT sh_test.check('US-25', 'A missing end time is a field error (HV001)',
  $q$INSERT INTO physician_shifts (staff_member_id, shift_type, starts_at) VALUES ({docstaff}, 'DAY', {tue08})$q$,
  'HV001', 'adm');
SELECT sh_test.check('US-25', 'An unknown shift type is a field error (HV001)',
  $q$INSERT INTO physician_shifts (staff_member_id, shift_type, starts_at, ends_at) VALUES ({docstaff}, 'WEEKEND', {tue08}, {tue14})$q$,
  'HV001', 'adm');
SELECT sh_test.check('US-25', 'Shift ends are aligned to quarter hours (23514)',
  $q$INSERT INTO physician_shifts (staff_member_id, shift_type, starts_at, ends_at)
     VALUES ({docstaff}, 'DAY', {tue08}, {tue14} + interval '10 minutes')$q$, '23514', 'adm');
SELECT sh_test.check('US-25', 'Overlapping shifts of the same physician are refused (HB011)',
  $q$INSERT INTO physician_shifts (staff_member_id, shift_type, starts_at, ends_at) VALUES ({docstaff}, 'ON_CALL', {mon08}, {wed08});
     INSERT INTO physician_shifts (staff_member_id, shift_type, starts_at, ends_at) VALUES ({docstaff}, 'DAY', {tue10}, {tue14})$q$,
  'HB011', 'adm');
SELECT sh_test.check('US-25', 'Back-to-back shifts do not overlap (Mon 08-20, then Mon 20 - Tue 08)',
  $q$INSERT INTO physician_shifts (staff_member_id, shift_type, starts_at, ends_at) VALUES ({docstaff}, 'DAY', {mon08}, {mon20});
     INSERT INTO physician_shifts (staff_member_id, shift_type, starts_at, ends_at) VALUES ({docstaff}, 'NIGHT', {mon20}, {tue08})$q$,
  '00000', 'adm',
  $q$SELECT count(*) = 2 FROM physician_shifts WHERE staff_member_id = {docstaff}$q$);
SELECT sh_test.check('US-25', 'Two physicians may have shifts at the same time',
  $q$INSERT INTO physician_shifts (staff_member_id, shift_type, starts_at, ends_at) VALUES ({docstaff}, 'ON_CALL', {mon08}, {wed08});
     INSERT INTO physician_shifts (staff_member_id, shift_type, starts_at, ends_at) VALUES ({doc2staff}, 'ON_CALL', {mon08}, {wed08})$q$,
  '00000', 'adm');
SELECT sh_test.check('US-25', 'Moving a shift onto another one is refused too (HB011)',
  $q$INSERT INTO physician_shifts (staff_member_id, shift_type, starts_at, ends_at) VALUES ({docstaff}, 'DAY', {mon08}, {mon20});
     INSERT INTO physician_shifts (staff_member_id, shift_type, starts_at, ends_at) VALUES ({docstaff}, 'DAY', {tue08}, {tue14});
     UPDATE physician_shifts SET starts_at = {mon12}, ends_at = {tue10} WHERE starts_at = {tue08}$q$, 'HB011', 'adm');
SELECT sh_test.check('US-25', 'Changing the end recomputes the duration',
  $q$INSERT INTO physician_shifts (staff_member_id, shift_type, starts_at, ends_at) VALUES ({docstaff}, 'ON_CALL', {mon08}, {wed08});
     UPDATE physician_shifts SET ends_at = {tue08} WHERE staff_member_id = {docstaff}$q$, '00000', 'adm',
  $q$SELECT duration_hours = 24.00 FROM physician_shifts WHERE staff_member_id = {docstaff}$q$);
SELECT sh_test.check('US-03', 'Deleting a shift is audited (RECORD_DELETE, PHYSICIAN_SHIFT)',
  $q$INSERT INTO physician_shifts (staff_member_id, shift_type, starts_at, ends_at) VALUES ({docstaff}, 'DAY', {tue08}, {tue14});
     DELETE FROM physician_shifts WHERE staff_member_id = {docstaff}$q$, '00000', 'adm',
  $q$SELECT EXISTS (SELECT 1 FROM audit_log l JOIN audit_actions a ON a.id = l.action_id
                      JOIN audit_entity_types t ON t.id = l.entity_type_id
                     WHERE a.code = 'RECORD_DELETE' AND t.code = 'PHYSICIAN_SHIFT')$q$);
SELECT sh_test.check('US-25', 'Shifts are for physicians only (HB012)',
  $q$INSERT INTO physician_shifts (staff_member_id, shift_type, starts_at, ends_at) VALUES ({nursestaff}, 'NIGHT', {mon20}, {tue08})$q$,
  'HB012', 'adm');
SELECT sh_test.check('US-25', 'A nurse cannot manage shifts (HA403)',
  $q$INSERT INTO physician_shifts (staff_member_id, shift_type, starts_at, ends_at) VALUES ({docstaff}, 'NIGHT', {mon20}, {tue08})$q$,
  'HA403', 'nurse');
SELECT sh_test.check('US-25', 'A physician cannot write their own shifts (HA403)',
  $q$INSERT INTO physician_shifts (staff_member_id, shift_type, starts_at, ends_at) VALUES ({docstaff}, 'NIGHT', {mon20}, {tue08})$q$,
  'HA403', 'doc');

-- ---------------------------------------------------------------------------- C. appointments use the whole shift
SELECT sh_test.check('US-11', 'Without a shift, Tuesday 03:00 is outside working hours (HB004)',
  $q$INSERT INTO appointments (patient_id, physician_id, starts_at, ends_at) VALUES ({pat}, {docstaff}, {tue03}, {tue03} + interval '15 minutes')$q$,
  'HB004', 'rec');
SELECT sh_test.check('US-25', 'Inside a 48-hour duty, Tuesday 03:00 can be booked',
  $q$SELECT set_config('hms.trusted_op', 'migration', true);
     INSERT INTO physician_shifts (staff_member_id, shift_type, starts_at, ends_at) VALUES ({docstaff}, 'ON_CALL', {mon08}, {wed08});
     SELECT set_config('hms.trusted_op', '', true);
     INSERT INTO appointments (patient_id, physician_id, starts_at, ends_at) VALUES ({pat}, {docstaff}, {tue03}, {tue03} + interval '15 minutes')$q$,
  '00000', 'rec');
SELECT sh_test.check('US-25', 'The last quarter hour of the duty can be booked (Wed 07:45)',
  $q$SELECT set_config('hms.trusted_op', 'migration', true);
     INSERT INTO physician_shifts (staff_member_id, shift_type, starts_at, ends_at) VALUES ({docstaff}, 'ON_CALL', {mon08}, {wed08});
     SELECT set_config('hms.trusted_op', '', true);
     INSERT INTO appointments (patient_id, physician_id, starts_at, ends_at) VALUES ({pat}, {docstaff}, {wed0745}, {wed08})$q$,
  '00000', 'rec');
SELECT sh_test.check('US-25', 'The end of the duty is exclusive (Wed 08:00 is refused, HB004)',
  $q$SELECT set_config('hms.trusted_op', 'migration', true);
     INSERT INTO physician_shifts (staff_member_id, shift_type, starts_at, ends_at) VALUES ({docstaff}, 'ON_CALL', {mon08}, {wed08});
     SELECT set_config('hms.trusted_op', '', true);
     INSERT INTO appointments (patient_id, physician_id, starts_at, ends_at) VALUES ({pat}, {docstaff}, {wed08}, {wed08} + interval '15 minutes')$q$,
  'HB004', 'rec');
SELECT sh_test.check('US-11', 'The weekly working hours still work on their own (Monday 09:00)',
  $q$INSERT INTO appointments (patient_id, physician_id, starts_at, ends_at) VALUES ({pat}, {docstaff}, {mon09}, {mon09} + interval '15 minutes')$q$,
  '00000', 'rec');

-- ---------------------------------------------------------------------------- D. availability
SELECT sh_test.check('US-11', 'Availability without shifts: Monday 09:00-12:00 only',
  $q$SELECT 1$q$, '00000', 'rec',
  $q$SELECT array_agg(p.starts_at ORDER BY p.starts_at) = ARRAY[{mon09}]
            AND array_agg(p.ends_at ORDER BY p.starts_at) = ARRAY[{mon12}]
       FROM physician_available_periods({docstaff}, {mon00}, {nextmon}) p$q$);
SELECT sh_test.check('US-25', 'Availability merges the weekly hours with the 48-hour duty into one period (Mon 08:00 - Wed 08:00)',
  $q$SELECT set_config('hms.trusted_op', 'migration', true);
     INSERT INTO physician_shifts (staff_member_id, shift_type, starts_at, ends_at) VALUES ({docstaff}, 'ON_CALL', {mon08}, {wed08});
     SELECT set_config('hms.trusted_op', '', true)$q$, '00000', 'rec',
  $q$SELECT array_agg(p.starts_at ORDER BY p.starts_at) = ARRAY[{mon08}]
            AND array_agg(p.ends_at ORDER BY p.starts_at) = ARRAY[{wed08}]
       FROM physician_available_periods({docstaff}, {mon00}, {nextmon}) p$q$);
SELECT sh_test.check('US-25', 'Availability is clipped to the requested window (Tue 00:00-06:00)',
  $q$SELECT set_config('hms.trusted_op', 'migration', true);
     INSERT INTO physician_shifts (staff_member_id, shift_type, starts_at, ends_at) VALUES ({docstaff}, 'ON_CALL', {mon08}, {wed08});
     SELECT set_config('hms.trusted_op', '', true)$q$, '00000', 'rec',
  $q$SELECT array_agg(p.starts_at) = ARRAY[{tue00}] AND array_agg(p.ends_at) = ARRAY[{tue06}]
       FROM physician_available_periods({docstaff}, {tue00}, {tue06}) p$q$);
SELECT sh_test.check('US-25', 'An empty or reversed window returns nothing',
  $q$SELECT 1$q$, '00000', 'rec',
  $q$SELECT count(*) = 0 FROM physician_available_periods({docstaff}, {tue06}, {tue00})$q$);

-- ---------------------------------------------------------------------------- results
\pset tuples_only off
\echo
SELECT n, story, CASE WHEN passed THEN 'PASS' ELSE 'FAIL' END AS status, label, CASE WHEN passed THEN '' ELSE info END AS info
FROM sh_test.results ORDER BY n;
SELECT count(*) FILTER (WHERE passed) AS passed, count(*) FILTER (WHERE NOT passed) AS failed FROM sh_test.results \gset
\echo Passed: :passed  Failed: :failed
ROLLBACK;
SELECT :failed = 0 AS all_tests_passed \gset
\if :all_tests_passed
    \echo ALL TESTS PASSED
\else
    \echo SOME TESTS FAILED
    DO $$ BEGIN RAISE EXCEPTION 'shift tests failed'; END $$;
\endif
