-- =============================================================================
-- HMS Community | acceptance tests for V27: patient check-in, status WAITING (US-16)
-- Requirements: SRS DR-16.1 to DR-16.4
-- Run against a database migrated to V29 or later (without db/seed), as the migration owner:
--     psql -X -v ON_ERROR_STOP=1 -f db-tests/check_in_tests.sql
-- Scenarios run as the backend role hms_app. Each scenario is undone after it runs.
-- Everything runs in ONE transaction that is rolled back at the end (no test data kept).
-- =============================================================================
\set ON_ERROR_STOP 1
\pset pager off
\pset tuples_only on
\pset footer off
BEGIN;

CREATE SCHEMA ci_test;
CREATE TABLE ci_test.results (n serial PRIMARY KEY, story text, label text, passed boolean, info text);
CREATE TABLE ci_test.ids (k text PRIMARY KEY, v uuid);
CREATE TABLE ci_test.ts (k text PRIMARY KEY, v timestamptz);

CREATE FUNCTION ci_test.ok(p_story text, p_label text, p_pass boolean, p_info text DEFAULT '') RETURNS void
    LANGUAGE sql AS $$ INSERT INTO ci_test.results (story, label, passed, info) VALUES (p_story, p_label, coalesce(p_pass, false), p_info) $$;

CREATE FUNCTION ci_test.id(p_key text) RETURNS uuid
    LANGUAGE sql STABLE AS $$ SELECT v FROM ci_test.ids WHERE k = p_key $$;

-- Replaces {key} placeholders with the ids and times of the setup.
CREATE FUNCTION ci_test.sql(p_template text) RETURNS text
    LANGUAGE plpgsql STABLE AS $$
DECLARE
    v_sql text := p_template;
    r     record;
BEGIN
    FOR r IN SELECT k, v FROM ci_test.ids LOOP
        v_sql := replace(v_sql, '{' || r.k || '}', quote_literal(r.v) || '::uuid');
    END LOOP;
    FOR r IN SELECT k, v FROM ci_test.ts LOOP
        v_sql := replace(v_sql, '{' || r.k || '}', quote_literal(r.v::text) || '::timestamptz');
    END LOOP;
    RETURN v_sql;
END $$;

-- Runs p_sql as hms_app (actor: account p_actor) and expects SQLSTATE p_state ('00000' = success).
-- On success, p_verify (run as the owner) must return true.
CREATE FUNCTION ci_test.check(p_story text, p_label text, p_sql text, p_state text, p_actor text DEFAULT 'adm',
                              p_verify text DEFAULT NULL) RETURNS void
    LANGUAGE plpgsql AS $$
DECLARE
    v_sql     text := ci_test.sql(p_sql);
    v_verify  text := ci_test.sql(p_verify);
    v_ok      boolean := true;
    v_state   text;
    v_message text;
BEGIN
    BEGIN
        PERFORM hms_set_context(ci_test.id(p_actor), NULL);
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
    INSERT INTO ci_test.results (story, label, passed, info) VALUES (p_story, p_label,
        v_state = p_state AND coalesce(v_ok, false),
        format('state=%s verify=%s message=%s', v_state, v_ok, left(v_message, 300)));
END $$;

-- ---------------------------------------------------------------------------- A. schema and permission
SELECT ci_test.ok('US-16', 'Only the Administrator and the Receptionist hold APPOINTMENT_CHECK_IN',
  (SELECT string_agg(r.code, ',' ORDER BY r.code)
   FROM role_permissions rp JOIN roles r ON r.id = rp.role_id JOIN permissions p ON p.id = rp.permission_id
   WHERE p.code = 'APPOINTMENT_CHECK_IN') = 'Administrator,Receptionist');
SELECT ci_test.ok('US-16', 'The permission catalogue names story US-16 and module appointments',
  EXISTS (SELECT 1 FROM permissions WHERE code = 'APPOINTMENT_CHECK_IN' AND story = 'US-16' AND module = 'appointments'));
SELECT ci_test.ok('US-16', 'The appointment statuses are exactly those of the SRS (NO_SHOW since V29)',
  (SELECT string_agg(m[1], ',' ORDER BY m[1])
   FROM pg_constraint c, regexp_matches(pg_get_constraintdef(c.oid), '''([A-Z_]+)''', 'g') m
   WHERE c.conname = 'ck_appointments_status') = 'CANCELLED,COMPLETED,IN_EXAMINATION,NO_SHOW,SCHEDULED,WAITING');

-- ---------------------------------------------------------------------------- setup (trusted, synthetic)
-- phys: Physician, docr: Doctor; both work every day 08:00-17:00. All appointments are tomorrow with phys,
-- one per status: sched and sched2 (SCHEDULED), wait, exam, done, canc.
SELECT set_config('hms.trusted_op', 'migration', true);
DO $$
DECLARE v_staff uuid; v_acc uuid; v_id uuid; v_dep uuid; v_ten timestamptz; v_start timestamptz; r record;
BEGIN
    INSERT INTO departments (name) VALUES ('Test Gelis Bolumu') RETURNING id INTO v_dep;
    FOR r IN SELECT * FROM (VALUES ('adm', 'Administrator', 'Yonetici', 'a', false), ('rec', 'Receptionist', 'Resepsiyon', 'b', false),
                                   ('phys', 'Physician', 'Hekim', 'c', true), ('docr', 'Doctor', 'Doktor', 'd', true),
                                   ('nurse', 'Nurse', 'Hemsire', 'e', false))
                           t(k, role, last, ch, bookable) LOOP
        INSERT INTO staff_members (role_id, first_name, last_name)
        SELECT id, 'Test', r.last FROM roles WHERE code = r.role RETURNING id INTO v_staff;
        INSERT INTO user_accounts (staff_member_id, username, password_hash)
        VALUES (v_staff, 'citest.' || r.k, '$2a$10$' || repeat(r.ch, 53)) RETURNING id INTO v_acc;
        INSERT INTO ci_test.ids VALUES (r.k, v_acc), (r.k || 'staff', v_staff);
        IF r.bookable THEN
            INSERT INTO doctor_departments (staff_member_id, department_id) VALUES (v_staff, v_dep);
            INSERT INTO physician_working_hours (staff_member_id, day_of_week, starts_at, ends_at)
            SELECT v_staff, d, TIME '08:00', TIME '17:00' FROM generate_series(1, 7) d;
        END IF;
    END LOOP;
    FOR r IN SELECT * FROM (VALUES ('pat', '90000000221', 'Bekleyen'), ('pat2', '90000000232', 'Diger')) t(k, nid, last) LOOP
        INSERT INTO patients (national_id, first_name, last_name, date_of_birth, gender, phone, address, condition_level)
        VALUES (r.nid, 'Test', r.last, DATE '1990-03-20', 'Female', '+90 555 000 05 00', 'Test adresi', 'MILD')
        RETURNING id INTO v_id;
        INSERT INTO ci_test.ids VALUES (r.k, v_id);
    END LOOP;

    v_ten := (date_trunc('day', now() AT TIME ZONE 'Europe/Istanbul') + interval '1 day 10 hours') AT TIME ZONE 'Europe/Istanbul';
    FOR r IN SELECT * FROM (VALUES (0, 'sched'), (1, 'wait'), (2, 'exam'), (3, 'done'), (4, 'canc'), (5, 'sched2')) t(i, k) LOOP
        v_start := v_ten + r.i * interval '15 minutes';
        INSERT INTO appointments (patient_id, physician_id, starts_at, ends_at)
        VALUES (ci_test.id('pat'), ci_test.id('physstaff'), v_start, v_start + interval '15 minutes') RETURNING id INTO v_id;
        INSERT INTO ci_test.ids VALUES (r.k, v_id);
        INSERT INTO ci_test.ts VALUES (r.k || '_at', v_start);
    END LOOP;
    INSERT INTO ci_test.ts VALUES ('free_at', v_ten + interval '3 hours');

    UPDATE appointments SET status = 'WAITING'   WHERE id = ci_test.id('wait');
    UPDATE appointments SET status = 'CANCELLED' WHERE id = ci_test.id('canc');
    UPDATE appointments SET status = 'IN_EXAMINATION' WHERE id IN (ci_test.id('exam'), ci_test.id('done'));
    INSERT INTO encounters (appointment_id, patient_id, physician_id)
    VALUES (ci_test.id('exam'), ci_test.id('pat'), ci_test.id('physstaff')),
           (ci_test.id('done'), ci_test.id('pat'), ci_test.id('physstaff'));
    UPDATE encounters SET status = 'COMPLETED', completed_at = now() WHERE appointment_id = ci_test.id('done');
    UPDATE appointments SET status = 'COMPLETED' WHERE id = ci_test.id('done');
END $$;
SELECT set_config('hms.trusted_op', '', true);

-- ---------------------------------------------------------------------------- B. check-in (DR-16.2, DR-16.3)
SELECT ci_test.check('US-16', 'The receptionist checks a patient in; physician, patient and time stay the same',
  $q$UPDATE appointments SET status = 'WAITING' WHERE id = {sched}$q$, '00000', 'rec',
  $q$SELECT status = 'WAITING' AND starts_at = {sched_at} AND physician_id = {physstaff} AND patient_id = {pat}
       FROM appointments WHERE id = {sched}$q$);
SELECT ci_test.check('US-16', 'The Administrator can check a patient in',
  $q$UPDATE appointments SET status = 'WAITING' WHERE id = {sched}$q$, '00000', 'adm');
SELECT ci_test.check('US-16', 'The physician of the appointment cannot check in (HA403)',
  $q$UPDATE appointments SET status = 'WAITING' WHERE id = {sched}$q$, 'HA403', 'phys');
SELECT ci_test.check('US-16', 'A nurse cannot check in (HA403)',
  $q$UPDATE appointments SET status = 'WAITING' WHERE id = {sched}$q$, 'HA403', 'nurse');
SELECT ci_test.check('US-05', 'After the Administrator revokes APPOINTMENT_CHECK_IN, the receptionist cannot check in (HA403)',
  $q$DELETE FROM role_permissions WHERE role_id = (SELECT id FROM roles WHERE code = 'Receptionist')
        AND permission_id = (SELECT id FROM permissions WHERE code = 'APPOINTMENT_CHECK_IN');
     SELECT hms_set_context({rec}, NULL);
     UPDATE appointments SET status = 'WAITING' WHERE id = {sched}$q$, 'HA403', 'adm');
SELECT ci_test.check('US-16', 'A new appointment cannot start as WAITING (HB001)',
  $q$INSERT INTO appointments (patient_id, physician_id, starts_at, ends_at, status)
     VALUES ({pat2}, {physstaff}, {free_at}, {free_at} + interval '15 minutes', 'WAITING')$q$, 'HB001', 'rec');
SELECT ci_test.check('US-16', 'Check-in cannot change the time in the same operation (HB001)',
  $q$UPDATE appointments SET status = 'WAITING', starts_at = {free_at}, ends_at = {free_at} + interval '15 minutes'
      WHERE id = {sched}$q$, 'HB001', 'rec');
SELECT ci_test.check('US-16', 'A cancelled appointment cannot be checked in (HB001)',
  $q$UPDATE appointments SET status = 'WAITING' WHERE id = {canc}$q$, 'HB001', 'rec');
SELECT ci_test.check('US-16', 'An appointment in examination cannot go back to WAITING (HB001)',
  $q$UPDATE appointments SET status = 'WAITING' WHERE id = {exam}$q$, 'HB001', 'adm');
SELECT ci_test.check('US-16', 'A completed appointment cannot be checked in (HB001)',
  $q$UPDATE appointments SET status = 'WAITING' WHERE id = {done}$q$, 'HB001', 'adm');
SELECT ci_test.check('US-16', 'A waiting appointment cannot go back to SCHEDULED (HB001)',
  $q$UPDATE appointments SET status = 'SCHEDULED' WHERE id = {wait}$q$, 'HB001', 'adm');

-- ---------------------------------------------------------------------------- C. examination (US-15)
SELECT ci_test.check('US-15', 'The physician starts the examination of a waiting patient (appointment first)',
  $q$UPDATE appointments SET status = 'IN_EXAMINATION' WHERE id = {wait};
     INSERT INTO encounters (appointment_id, patient_id, physician_id) VALUES ({wait}, {pat}, {physstaff});
     SET CONSTRAINTS ALL IMMEDIATE$q$, '00000', 'phys',
  $q$SELECT a.status = 'IN_EXAMINATION' AND e.status = 'IN_EXAMINATION'
       FROM appointments a JOIN encounters e ON e.appointment_id = a.id WHERE a.id = {wait}$q$);
SELECT ci_test.check('US-15', 'The physician starts the examination of a waiting patient (encounter first)',
  $q$INSERT INTO encounters (appointment_id, patient_id, physician_id) VALUES ({wait}, {pat}, {physstaff});
     UPDATE appointments SET status = 'IN_EXAMINATION' WHERE id = {wait};
     SET CONSTRAINTS ALL IMMEDIATE$q$, '00000', 'phys');
SELECT ci_test.check('US-15', 'Whole flow: check-in by the receptionist, examination and completion by the physician',
  $q$UPDATE appointments SET status = 'WAITING' WHERE id = {sched};
     SELECT hms_set_context({phys}, NULL);
     UPDATE appointments SET status = 'IN_EXAMINATION' WHERE id = {sched};
     INSERT INTO encounters (appointment_id, patient_id, physician_id) VALUES ({sched}, {pat}, {physstaff});
     UPDATE encounters SET status = 'COMPLETED', completed_at = now() WHERE appointment_id = {sched};
     UPDATE appointments SET status = 'COMPLETED' WHERE id = {sched};
     SET CONSTRAINTS ALL IMMEDIATE$q$, '00000', 'rec',
  $q$SELECT status = 'COMPLETED' FROM appointments WHERE id = {sched}$q$);
SELECT ci_test.check('US-15', 'Check-in is not a condition: a scheduled appointment can still be started directly',
  $q$UPDATE appointments SET status = 'IN_EXAMINATION' WHERE id = {sched};
     INSERT INTO encounters (appointment_id, patient_id, physician_id) VALUES ({sched}, {pat}, {physstaff});
     SET CONSTRAINTS ALL IMMEDIATE$q$, '00000', 'phys');
SELECT ci_test.check('US-15', 'Another doctor cannot start the examination of a waiting patient (HC002)',
  $q$UPDATE appointments SET status = 'IN_EXAMINATION' WHERE id = {wait}$q$, 'HC002', 'docr');
SELECT ci_test.check('US-15', 'The receptionist cannot start an examination (HA403)',
  $q$UPDATE appointments SET status = 'IN_EXAMINATION' WHERE id = {wait}$q$, 'HA403', 'rec');
SELECT ci_test.check('US-15', 'A waiting appointment cannot be completed without an examination (HB001)',
  $q$UPDATE appointments SET status = 'COMPLETED' WHERE id = {wait}$q$, 'HB001', 'phys');
SELECT ci_test.check('US-15', 'An encounter still cannot be opened for a cancelled appointment (HB005)',
  $q$INSERT INTO encounters (appointment_id, patient_id, physician_id) VALUES ({canc}, {pat}, {physstaff})$q$, 'HB005', 'phys');

-- ---------------------------------------------------------------------------- D. cancel, reschedule and slot
SELECT ci_test.check('US-12', 'A waiting patient who leaves: the receptionist cancels, the slot can be booked again',
  $q$UPDATE appointments SET status = 'CANCELLED' WHERE id = {wait};
     INSERT INTO appointments (patient_id, physician_id, starts_at, ends_at)
     VALUES ({pat2}, {physstaff}, {wait_at}, {wait_at} + interval '15 minutes')$q$, '00000', 'rec',
  $q$SELECT count(*) = 2 AND count(*) FILTER (WHERE status = 'CANCELLED') = 1
       FROM appointments WHERE physician_id = {physstaff} AND starts_at = {wait_at}$q$);
SELECT ci_test.check('US-12', 'The physician cannot cancel a waiting appointment (HA403)',
  $q$UPDATE appointments SET status = 'CANCELLED' WHERE id = {wait}$q$, 'HA403', 'phys');
SELECT ci_test.check('US-12', 'An appointment in examination still cannot be cancelled (HB001)',
  $q$UPDATE appointments SET status = 'CANCELLED' WHERE id = {exam}$q$, 'HB001', 'rec');
SELECT ci_test.check('US-13', 'A waiting appointment cannot be rescheduled (HB001)',
  $q$UPDATE appointments SET starts_at = {free_at}, ends_at = {free_at} + interval '15 minutes' WHERE id = {wait}$q$, 'HB001', 'rec');
SELECT ci_test.check('US-13', 'A scheduled appointment can still be rescheduled',
  $q$UPDATE appointments SET starts_at = {free_at}, ends_at = {free_at} + interval '15 minutes' WHERE id = {sched2}$q$, '00000', 'rec');
SELECT ci_test.check('US-11', 'A waiting appointment keeps the slot of the physician (23505)',
  $q$INSERT INTO appointments (patient_id, physician_id, starts_at, ends_at)
     VALUES ({pat2}, {physstaff}, {wait_at}, {wait_at} + interval '15 minutes')$q$, '23505', 'rec');
SELECT ci_test.check('US-11', 'A waiting appointment keeps the slot of the patient at another doctor (23505)',
  $q$INSERT INTO appointments (patient_id, physician_id, starts_at, ends_at)
     VALUES ({pat}, {docrstaff}, {wait_at}, {wait_at} + interval '15 minutes')$q$, '23505', 'rec');

-- ---------------------------------------------------------------------------- E. audit (DR-16.4, US-03)
SELECT ci_test.check('US-03', 'Check-in is logged once with the actor and the previous and new status',
  $q$UPDATE appointments SET status = 'WAITING' WHERE id = {sched}$q$, '00000', 'rec',
  $q$SELECT count(*) = 1 AND bool_and(act.code = 'RECORD_UPDATE' AND l.actor_user_id = {rec}
                                      AND l.details -> 'changes' = '{"status": ["SCHEDULED", "WAITING"]}'::jsonb)
       FROM audit_log l JOIN audit_actions act ON act.id = l.action_id
      WHERE l.entity_id = {sched} AND l.actor_user_id IS NOT NULL$q$);
SELECT ci_test.check('US-03', 'Cancelling a waiting appointment is logged as RECORD_CANCEL',
  $q$UPDATE appointments SET status = 'CANCELLED' WHERE id = {wait}$q$, '00000', 'rec',
  $q$SELECT EXISTS (SELECT 1 FROM audit_log l JOIN audit_actions act ON act.id = l.action_id
                    WHERE l.entity_id = {wait} AND act.code = 'RECORD_CANCEL' AND l.actor_user_id = {rec}
                      AND l.details -> 'changes' -> 'status' = '["WAITING", "CANCELLED"]'::jsonb)$q$);

-- ---------------------------------------------------------------------------- results
\pset tuples_only off
\echo
SELECT n, story, CASE WHEN passed THEN 'PASS' ELSE 'FAIL' END AS status, label, CASE WHEN passed THEN '' ELSE info END AS info
FROM ci_test.results ORDER BY n;
SELECT count(*) FILTER (WHERE passed) AS passed, count(*) FILTER (WHERE NOT passed) AS failed FROM ci_test.results \gset
\echo Passed: :passed  Failed: :failed
ROLLBACK;
SELECT :failed = 0 AS all_tests_passed \gset
\if :all_tests_passed
    \echo ALL TESTS PASSED
\else
    \echo SOME TESTS FAILED
    DO $$ BEGIN RAISE EXCEPTION 'check-in tests failed'; END $$;
\endif
