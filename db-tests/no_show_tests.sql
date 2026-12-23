-- =============================================================================
-- HMS Community | acceptance tests for V29: missed appointments, status NO_SHOW (US-16)
-- Requirements: SRS DR-16.5 to DR-16.7
-- Run against a database migrated to V29 or later (without db/seed), as the migration owner:
--     psql -X -v ON_ERROR_STOP=1 -f db-tests/no_show_tests.sql
-- Scenarios run as the backend role hms_app. Each scenario is undone after it runs.
-- Everything runs in ONE transaction that is rolled back at the end (no test data kept).
-- =============================================================================
\set ON_ERROR_STOP 1
\pset pager off
\pset tuples_only on
\pset footer off
BEGIN;

CREATE SCHEMA ns_test;
CREATE TABLE ns_test.results (n serial PRIMARY KEY, story text, label text, passed boolean, info text);
CREATE TABLE ns_test.ids (k text PRIMARY KEY, v uuid);
CREATE TABLE ns_test.ts (k text PRIMARY KEY, v timestamptz);

CREATE FUNCTION ns_test.ok(p_story text, p_label text, p_pass boolean, p_info text DEFAULT '') RETURNS void
    LANGUAGE sql AS $$ INSERT INTO ns_test.results (story, label, passed, info) VALUES (p_story, p_label, coalesce(p_pass, false), p_info) $$;

CREATE FUNCTION ns_test.id(p_key text) RETURNS uuid
    LANGUAGE sql STABLE AS $$ SELECT v FROM ns_test.ids WHERE k = p_key $$;

-- Replaces {key} placeholders with the ids and times of the setup.
CREATE FUNCTION ns_test.sql(p_template text) RETURNS text
    LANGUAGE plpgsql STABLE AS $$
DECLARE
    v_sql text := p_template;
    r     record;
BEGIN
    FOR r IN SELECT k, v FROM ns_test.ids LOOP
        v_sql := replace(v_sql, '{' || r.k || '}', quote_literal(r.v) || '::uuid');
    END LOOP;
    FOR r IN SELECT k, v FROM ns_test.ts LOOP
        v_sql := replace(v_sql, '{' || r.k || '}', quote_literal(r.v::text) || '::timestamptz');
    END LOOP;
    RETURN v_sql;
END $$;

-- Runs p_sql as hms_app (actor: account p_actor) and expects SQLSTATE p_state ('00000' = success).
-- On success, p_verify (run as the owner) must return true.
CREATE FUNCTION ns_test.check(p_story text, p_label text, p_sql text, p_state text, p_actor text DEFAULT 'adm',
                              p_verify text DEFAULT NULL) RETURNS void
    LANGUAGE plpgsql AS $$
DECLARE
    v_sql     text := ns_test.sql(p_sql);
    v_verify  text := ns_test.sql(p_verify);
    v_ok      boolean := true;
    v_state   text;
    v_message text;
BEGIN
    BEGIN
        PERFORM hms_set_context(ns_test.id(p_actor), NULL);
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
    INSERT INTO ns_test.results (story, label, passed, info) VALUES (p_story, p_label,
        v_state = p_state AND coalesce(v_ok, false),
        format('state=%s verify=%s message=%s', v_state, v_ok, left(v_message, 300)));
END $$;

-- ---------------------------------------------------------------------------- A. schema and permission
SELECT ns_test.ok('US-16', 'The appointment statuses are exactly the six of the SRS',
  (SELECT string_agg(m[1], ',' ORDER BY m[1])
   FROM pg_constraint c, regexp_matches(pg_get_constraintdef(c.oid), '''([A-Z_]+)''', 'g') m
   WHERE c.conname = 'ck_appointments_status') = 'CANCELLED,COMPLETED,IN_EXAMINATION,NO_SHOW,SCHEDULED,WAITING');
SELECT ns_test.ok('US-16', 'Recording a missed appointment uses the check-in permission (Administrator, Receptionist)',
  (SELECT string_agg(r.code, ',' ORDER BY r.code)
   FROM role_permissions rp JOIN roles r ON r.id = rp.role_id JOIN permissions p ON p.id = rp.permission_id
   WHERE p.code = 'APPOINTMENT_CHECK_IN' AND p.description_en LIKE '%No-Show%') = 'Administrator,Receptionist');

-- ---------------------------------------------------------------------------- setup (trusted, synthetic)
-- phys: Physician, docr: Doctor; both work every day 08:00-17:00. Yesterday with phys, one per status:
-- sched, sched2 (SCHEDULED), wait, exam, done, canc, miss (NO_SHOW). Tomorrow: next (SCHEDULED).
SELECT set_config('hms.trusted_op', 'migration', true);
ALTER TABLE appointments DISABLE TRIGGER trg_20_appointments_slot_rules;
DO $$
DECLARE v_staff uuid; v_acc uuid; v_id uuid; v_dep uuid; v_ten timestamptz; v_start timestamptz; r record;
BEGIN
    INSERT INTO departments (name) VALUES ('Test Gelmeme Bolumu') RETURNING id INTO v_dep;
    FOR r IN SELECT * FROM (VALUES ('adm', 'Administrator', 'Yonetici', 'a', false), ('rec', 'Receptionist', 'Resepsiyon', 'b', false),
                                   ('phys', 'Physician', 'Hekim', 'c', true), ('docr', 'Doctor', 'Doktor', 'd', true),
                                   ('nurse', 'Nurse', 'Hemsire', 'e', false))
                           t(k, role, last, ch, bookable) LOOP
        INSERT INTO staff_members (role_id, first_name, last_name)
        SELECT id, 'Test', r.last FROM roles WHERE code = r.role RETURNING id INTO v_staff;
        INSERT INTO user_accounts (staff_member_id, username, password_hash)
        VALUES (v_staff, 'nstest.' || r.k, '$2a$10$' || repeat(r.ch, 53)) RETURNING id INTO v_acc;
        INSERT INTO ns_test.ids VALUES (r.k, v_acc), (r.k || 'staff', v_staff);
        IF r.bookable THEN
            INSERT INTO doctor_departments (staff_member_id, department_id) VALUES (v_staff, v_dep);
            INSERT INTO physician_working_hours (staff_member_id, day_of_week, starts_at, ends_at)
            SELECT v_staff, d, TIME '08:00', TIME '17:00' FROM generate_series(1, 7) d;
        END IF;
    END LOOP;
    INSERT INTO patients (national_id, first_name, last_name, date_of_birth, gender, phone, address, condition_level)
    VALUES ('90000000221', 'Test', 'Gelmeyen', DATE '1990-03-20', 'Female', '+90 555 000 05 00', 'Test adresi', 'MILD')
    RETURNING id INTO v_id;
    INSERT INTO ns_test.ids VALUES ('pat', v_id);

    v_ten := (date_trunc('day', now() AT TIME ZONE 'Europe/Istanbul') + interval '10 hours') AT TIME ZONE 'Europe/Istanbul';
    FOR r IN SELECT * FROM (VALUES (0, -1, 'sched'), (1, -1, 'wait'), (2, -1, 'exam'), (3, -1, 'done'), (4, -1, 'canc'),
                                   (5, -1, 'sched2'), (6, -1, 'miss'), (0, 1, 'next')) t(i, d, k) LOOP
        v_start := v_ten + r.d * interval '1 day' + r.i * interval '15 minutes';
        INSERT INTO appointments (patient_id, physician_id, starts_at, ends_at)
        VALUES (ns_test.id('pat'), ns_test.id('physstaff'), v_start, v_start + interval '15 minutes') RETURNING id INTO v_id;
        INSERT INTO ns_test.ids VALUES (r.k, v_id);
        INSERT INTO ns_test.ts VALUES (r.k || '_at', v_start);
    END LOOP;
    INSERT INTO ns_test.ts VALUES ('free_at', v_ten + interval '1 day 3 hours');

    UPDATE appointments SET status = 'NO_SHOW'   WHERE id = ns_test.id('miss');
    UPDATE appointments SET status = 'WAITING'   WHERE id = ns_test.id('wait');
    UPDATE appointments SET status = 'CANCELLED' WHERE id = ns_test.id('canc');
    UPDATE appointments SET status = 'IN_EXAMINATION' WHERE id IN (ns_test.id('exam'), ns_test.id('done'));
    INSERT INTO encounters (appointment_id, patient_id, physician_id)
    VALUES (ns_test.id('exam'), ns_test.id('pat'), ns_test.id('physstaff')),
           (ns_test.id('done'), ns_test.id('pat'), ns_test.id('physstaff'));
    UPDATE encounters SET status = 'COMPLETED', completed_at = now() WHERE appointment_id = ns_test.id('done');
    UPDATE appointments SET status = 'COMPLETED' WHERE id = ns_test.id('done');
END $$;
SET CONSTRAINTS ALL IMMEDIATE;
SET CONSTRAINTS ALL DEFERRED;
ALTER TABLE appointments ENABLE TRIGGER trg_20_appointments_slot_rules;
SELECT set_config('hms.trusted_op', '', true);

-- ---------------------------------------------------------------------------- B. missed appointment (DR-16.5, DR-16.6)
SELECT ns_test.check('US-16', 'The receptionist marks a past appointment as missed; physician, patient and time stay the same',
  $q$UPDATE appointments SET status = 'NO_SHOW' WHERE id = {sched}$q$, '00000', 'rec',
  $q$SELECT status = 'NO_SHOW' AND starts_at = {sched_at} AND physician_id = {physstaff} AND patient_id = {pat}
       FROM appointments WHERE id = {sched}$q$);
SELECT ns_test.check('US-16', 'The Administrator can mark a past appointment as missed',
  $q$UPDATE appointments SET status = 'NO_SHOW' WHERE id = {sched}$q$, '00000', 'adm');
SELECT ns_test.check('US-16', 'An appointment whose time has not passed cannot be marked as missed (HB001)',
  $q$UPDATE appointments SET status = 'NO_SHOW' WHERE id = {next}$q$, 'HB001', 'rec');
SELECT ns_test.check('US-16', 'The time rule also applies to the Administrator (HB001)',
  $q$UPDATE appointments SET status = 'NO_SHOW' WHERE id = {next}$q$, 'HB001', 'adm');
SELECT ns_test.check('US-16', 'The physician of the appointment cannot mark it as missed (HA403)',
  $q$UPDATE appointments SET status = 'NO_SHOW' WHERE id = {sched}$q$, 'HA403', 'phys');
SELECT ns_test.check('US-16', 'A nurse cannot mark an appointment as missed (HA403)',
  $q$UPDATE appointments SET status = 'NO_SHOW' WHERE id = {sched}$q$, 'HA403', 'nurse');
SELECT ns_test.check('US-05', 'After the Administrator revokes APPOINTMENT_CHECK_IN, the receptionist cannot mark it (HA403)',
  $q$DELETE FROM role_permissions WHERE role_id = (SELECT id FROM roles WHERE code = 'Receptionist')
        AND permission_id = (SELECT id FROM permissions WHERE code = 'APPOINTMENT_CHECK_IN');
     SELECT hms_set_context({rec}, NULL);
     UPDATE appointments SET status = 'NO_SHOW' WHERE id = {sched}$q$, 'HA403', 'adm');
SELECT ns_test.check('US-16', 'A new appointment cannot start as NO_SHOW (HB001)',
  $q$INSERT INTO appointments (patient_id, physician_id, starts_at, ends_at, status)
     VALUES ({pat}, {physstaff}, {free_at}, {free_at} + interval '15 minutes', 'NO_SHOW')$q$, 'HB001', 'rec');
SELECT ns_test.check('US-16', 'A patient who arrived cannot be marked as missed (HB001)',
  $q$UPDATE appointments SET status = 'NO_SHOW' WHERE id = {wait}$q$, 'HB001', 'rec');
SELECT ns_test.check('US-16', 'An appointment in examination cannot be marked as missed (HB001)',
  $q$UPDATE appointments SET status = 'NO_SHOW' WHERE id = {exam}$q$, 'HB001', 'adm');
SELECT ns_test.check('US-16', 'A completed appointment cannot be marked as missed (HB001)',
  $q$UPDATE appointments SET status = 'NO_SHOW' WHERE id = {done}$q$, 'HB001', 'adm');
SELECT ns_test.check('US-16', 'A cancelled appointment cannot be marked as missed (HB001)',
  $q$UPDATE appointments SET status = 'NO_SHOW' WHERE id = {canc}$q$, 'HB001', 'rec');
SELECT ns_test.check('US-16', 'A status outside the list is refused (HB001)',
  $q$UPDATE appointments SET status = 'MISSED' WHERE id = {sched}$q$, 'HB001', 'adm');

-- ---------------------------------------------------------------------------- C. late arrival and other changes (DR-16.6)
SELECT ns_test.check('US-16', 'A patient who comes late: the receptionist records the arrival and the physician examines',
  $q$UPDATE appointments SET status = 'WAITING' WHERE id = {miss};
     SELECT hms_set_context({phys}, NULL);
     UPDATE appointments SET status = 'IN_EXAMINATION' WHERE id = {miss};
     INSERT INTO encounters (appointment_id, patient_id, physician_id) VALUES ({miss}, {pat}, {physstaff});
     SET CONSTRAINTS ALL IMMEDIATE$q$, '00000', 'rec',
  $q$SELECT status = 'IN_EXAMINATION' FROM appointments WHERE id = {miss}$q$);
SELECT ns_test.check('US-16', 'The physician cannot record a late arrival (HA403)',
  $q$UPDATE appointments SET status = 'WAITING' WHERE id = {miss}$q$, 'HA403', 'phys');
SELECT ns_test.check('US-16', 'A missed appointment cannot go back to SCHEDULED (HB001)',
  $q$UPDATE appointments SET status = 'SCHEDULED' WHERE id = {miss}$q$, 'HB001', 'adm');
SELECT ns_test.check('US-15', 'The examination of a missed appointment cannot start directly (HB001)',
  $q$UPDATE appointments SET status = 'IN_EXAMINATION' WHERE id = {miss}$q$, 'HB001', 'phys');
SELECT ns_test.check('US-15', 'An encounter cannot be opened for a missed appointment (HB005)',
  $q$INSERT INTO encounters (appointment_id, patient_id, physician_id) VALUES ({miss}, {pat}, {physstaff})$q$, 'HB005', 'phys');
SELECT ns_test.check('US-15', 'A missed appointment cannot be completed (HB001)',
  $q$UPDATE appointments SET status = 'COMPLETED' WHERE id = {miss}$q$, 'HB001', 'phys');
SELECT ns_test.check('US-15', 'A late entry still works: the physician starts a past scheduled appointment without check-in',
  $q$UPDATE appointments SET status = 'IN_EXAMINATION' WHERE id = {sched2};
     INSERT INTO encounters (appointment_id, patient_id, physician_id) VALUES ({sched2}, {pat}, {physstaff});
     SET CONSTRAINTS ALL IMMEDIATE$q$, '00000', 'phys');
SELECT ns_test.check('US-12', 'A missed appointment cannot be cancelled (HB001)',
  $q$UPDATE appointments SET status = 'CANCELLED' WHERE id = {miss}$q$, 'HB001', 'rec');
SELECT ns_test.check('US-13', 'A missed appointment cannot be rescheduled (HB001)',
  $q$UPDATE appointments SET starts_at = {free_at}, ends_at = {free_at} + interval '15 minutes' WHERE id = {miss}$q$, 'HB001', 'rec');
SELECT ns_test.check('US-11', 'The patient gets a new appointment instead; the missed one stays in the history',
  $q$INSERT INTO appointments (patient_id, physician_id, starts_at, ends_at)
     VALUES ({pat}, {physstaff}, {free_at}, {free_at} + interval '15 minutes')$q$, '00000', 'rec',
  $q$SELECT status = 'NO_SHOW' FROM appointments WHERE id = {miss}$q$);

-- ---------------------------------------------------------------------------- D. audit (DR-16.7, US-03)
SELECT ns_test.check('US-03', 'A missed appointment is logged once with the actor and the previous and new status',
  $q$UPDATE appointments SET status = 'NO_SHOW' WHERE id = {sched}$q$, '00000', 'rec',
  $q$SELECT count(*) = 1 AND bool_and(act.code = 'RECORD_UPDATE' AND l.actor_user_id = {rec}
                                      AND l.details -> 'changes' = '{"status": ["SCHEDULED", "NO_SHOW"]}'::jsonb)
       FROM audit_log l JOIN audit_actions act ON act.id = l.action_id
      WHERE l.entity_id = {sched} AND l.actor_user_id IS NOT NULL$q$);
SELECT ns_test.check('US-03', 'A late arrival is logged with the previous and new status',
  $q$UPDATE appointments SET status = 'WAITING' WHERE id = {miss}$q$, '00000', 'rec',
  $q$SELECT EXISTS (SELECT 1 FROM audit_log l WHERE l.entity_id = {miss} AND l.actor_user_id = {rec}
                      AND l.details -> 'changes' = '{"status": ["NO_SHOW", "WAITING"]}'::jsonb)$q$);

-- ---------------------------------------------------------------------------- results
\pset tuples_only off
\echo
SELECT n, story, CASE WHEN passed THEN 'PASS' ELSE 'FAIL' END AS status, label, CASE WHEN passed THEN '' ELSE info END AS info
FROM ns_test.results ORDER BY n;
SELECT count(*) FILTER (WHERE passed) AS passed, count(*) FILTER (WHERE NOT passed) AS failed FROM ns_test.results \gset
\echo Passed: :passed  Failed: :failed
ROLLBACK;
SELECT :failed = 0 AS all_tests_passed \gset
\if :all_tests_passed
    \echo ALL TESTS PASSED
\else
    \echo SOME TESTS FAILED
    DO $$ BEGIN RAISE EXCEPTION 'missed appointment tests failed'; END $$;
\endif
