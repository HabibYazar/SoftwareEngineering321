-- =============================================================================
-- HMS Community | acceptance tests for V13: an appointment and its encounter are
-- completed together (US-15, #108, Option A)
-- Run against a database migrated to V13 (without db/seed), as the migration owner:
--     psql -X -v ON_ERROR_STOP=1 -f db-tests/encounter_completion_tests.sql
-- Scenarios run as the backend role hms_app. Each scenario is undone after it runs, and
-- "SET CONSTRAINTS ... IMMEDIATE" stands in for COMMIT, because the V13 check is deferred.
-- Everything runs in ONE transaction that is rolled back at the end.
-- =============================================================================
\set ON_ERROR_STOP 1
\pset pager off
\pset tuples_only on
\pset footer off
BEGIN;

CREATE SCHEMA ec_test;
GRANT USAGE ON SCHEMA ec_test TO hms_app;
CREATE TABLE ec_test.results (n serial PRIMARY KEY, label text, passed boolean, info text);
CREATE TABLE ec_test.ids (k text PRIMARY KEY, v uuid);

-- Runs p_sql as hms_app (actor: account p_actor), then, if p_at_commit, fires the deferred V13
-- checks as COMMIT would. The scenario is always undone. Checks SQLSTATE and a LIKE pattern on MESSAGE.
CREATE FUNCTION ec_test.check(p_label text, p_sql text, p_state text, p_message_like text DEFAULT NULL,
                              p_at_commit boolean DEFAULT true, p_actor text DEFAULT 'doc') RETURNS void
    LANGUAGE plpgsql AS $$
DECLARE
    v_actor   uuid := (SELECT v FROM ec_test.ids WHERE k = p_actor);
    v_state   text;
    v_message text;
BEGIN
    BEGIN
        PERFORM hms_set_context(v_actor, NULL);
        EXECUTE 'SET LOCAL ROLE hms_app';
        EXECUTE p_sql;
        IF p_at_commit THEN
            EXECUTE 'SET CONSTRAINTS trg_95_appointments_completion, trg_95_encounters_completion IMMEDIATE';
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
    INSERT INTO ec_test.results (label, passed, info) VALUES (p_label,
        v_state = p_state AND (p_message_like IS NULL OR v_message LIKE p_message_like),
        format('state=%s message=%s', v_state, left(v_message, 300)));
END $$;

CREATE FUNCTION ec_test.ok(p_label text, p_pass boolean, p_info text DEFAULT '') RETURNS void
    LANGUAGE sql AS $$ INSERT INTO ec_test.results (label, passed, info) VALUES (p_label, coalesce(p_pass, false), p_info) $$;

-- Builds "UPDATE/INSERT" snippets with the ids of the setup, so the scenarios stay readable.
CREATE FUNCTION ec_test.sql(p_template text, p_appointment text) RETURNS text
    LANGUAGE sql STABLE AS $$
    SELECT replace(replace(replace(p_template,
        ':app',   quote_literal((SELECT v FROM ec_test.ids WHERE k = p_appointment)) || '::uuid'),
        ':pat',   quote_literal((SELECT v FROM ec_test.ids WHERE k = 'pat')) || '::uuid'),
        ':staff', quote_literal((SELECT v FROM ec_test.ids WHERE k = 'docstaff')) || '::uuid')
$$;

-- ---------------------------------------------------------------------------- setup (trusted, synthetic)
SELECT set_config('hms.trusted_op', 'migration', true);
DO $$
DECLARE v_dep uuid; v_doc uuid; v_doc_acc uuid; v_rec uuid; v_rec_acc uuid; v_adm uuid; v_adm_acc uuid;
        v_pat uuid; v_app uuid; v_day timestamptz; i int;
BEGIN
    INSERT INTO departments (name) VALUES ('Test Dahiliye') RETURNING id INTO v_dep;
    INSERT INTO staff_members (role_id, first_name, last_name) SELECT id, 'Test', 'Hekim' FROM roles WHERE code = 'Physician' RETURNING id INTO v_doc;
    INSERT INTO user_accounts (staff_member_id, username, password_hash) VALUES (v_doc, 'test.hekim', '$2a$10$' || repeat('a', 53)) RETURNING id INTO v_doc_acc;
    INSERT INTO staff_members (role_id, first_name, last_name) SELECT id, 'Test', 'Resepsiyon' FROM roles WHERE code = 'Receptionist' RETURNING id INTO v_rec;
    INSERT INTO user_accounts (staff_member_id, username, password_hash) VALUES (v_rec, 'test.resepsiyon', '$2a$10$' || repeat('b', 53)) RETURNING id INTO v_rec_acc;
    INSERT INTO staff_members (role_id, first_name, last_name) SELECT id, 'Test', 'Yonetici' FROM roles WHERE code = 'Administrator' RETURNING id INTO v_adm;
    INSERT INTO user_accounts (staff_member_id, username, password_hash) VALUES (v_adm, 'test.yonetici', '$2a$10$' || repeat('c', 53)) RETURNING id INTO v_adm_acc;
    INSERT INTO doctor_departments (staff_member_id, department_id) VALUES (v_doc, v_dep);
    INSERT INTO physician_working_hours (staff_member_id, day_of_week, starts_at, ends_at)
    SELECT v_doc, d, TIME '08:00', TIME '17:00' FROM generate_series(1, 7) d;
    INSERT INTO patients (national_id, first_name, last_name, date_of_birth, gender, phone, address, condition_level)
    VALUES ('90000000013', 'Test', 'Hasta', DATE '1985-06-15', 'Female', '+90 555 000 00 13', 'Test adresi', 'MILD') RETURNING id INTO v_pat;
    -- Six SCHEDULED appointments tomorrow from 10:00 (hospital time), 15 minutes apart.
    v_day := (date_trunc('day', now() AT TIME ZONE 'Europe/Istanbul') + interval '1 day 10 hours') AT TIME ZONE 'Europe/Istanbul';
    FOR i IN 1..6 LOOP
        INSERT INTO appointments (patient_id, physician_id, starts_at, ends_at)
        VALUES (v_pat, v_doc, v_day + (i - 1) * interval '15 minutes', v_day + i * interval '15 minutes')
        RETURNING id INTO v_app;
        INSERT INTO ec_test.ids VALUES ('a' || i, v_app);
    END LOOP;
    INSERT INTO ec_test.ids VALUES ('doc', v_doc_acc), ('docstaff', v_doc), ('rec', v_rec_acc), ('adm', v_adm_acc), ('pat', v_pat);
END $$;
SELECT set_config('hms.trusted_op', '', true);
GRANT SELECT ON ec_test.ids TO hms_app;

-- ---------------------------------------------------------------------------- the V13 triggers
SELECT ec_test.ok('V13: both completion triggers exist and are DEFERRABLE INITIALLY DEFERRED',
  (SELECT count(*) FROM pg_trigger
   WHERE tgname IN ('trg_95_appointments_completion', 'trg_95_encounters_completion')
     AND tgdeferrable AND tginitdeferred) = 2);
SELECT ec_test.ok('V13: no existing appointment breaks the rule',
  NOT EXISTS (SELECT 1 FROM appointments a
              WHERE (a.status = 'COMPLETED') <> EXISTS (SELECT 1 FROM encounters e
                                                        WHERE e.appointment_id = a.id AND e.status = 'COMPLETED')));

-- ---------------------------------------------------------------------------- allowed (US-15 flow)
SELECT ec_test.check('Start: appointment IN_EXAMINATION and its encounter in one transaction',
  ec_test.sql($q$UPDATE appointments SET status = 'IN_EXAMINATION' WHERE id = :app;
                INSERT INTO encounters (appointment_id, patient_id, physician_id) VALUES (:app, :pat, :staff)$q$, 'a1'),
  '00000');
SELECT ec_test.check('Complete: appointment first, then encounter, in one transaction',
  ec_test.sql($q$UPDATE appointments SET status = 'IN_EXAMINATION' WHERE id = :app;
                INSERT INTO encounters (appointment_id, patient_id, physician_id) VALUES (:app, :pat, :staff);
                UPDATE appointments SET status = 'COMPLETED' WHERE id = :app;
                UPDATE encounters SET status = 'COMPLETED', completed_at = now() WHERE appointment_id = :app$q$, 'a1'),
  '00000');
SELECT ec_test.check('Complete: encounter first, then appointment (the order does not matter)',
  ec_test.sql($q$UPDATE appointments SET status = 'IN_EXAMINATION' WHERE id = :app;
                INSERT INTO encounters (appointment_id, patient_id, physician_id) VALUES (:app, :pat, :staff);
                UPDATE encounters SET status = 'COMPLETED', completed_at = now() WHERE appointment_id = :app;
                UPDATE appointments SET status = 'COMPLETED' WHERE id = :app$q$, 'a2'),
  '00000');

-- ---------------------------------------------------------------------------- refused (HB005 at commit)
SELECT ec_test.check('#108 finding: appointment COMPLETED while its encounter is still IN_EXAMINATION is refused (HB005)',
  ec_test.sql($q$UPDATE appointments SET status = 'IN_EXAMINATION' WHERE id = :app;
                INSERT INTO encounters (appointment_id, patient_id, physician_id) VALUES (:app, :pat, :staff);
                UPDATE appointments SET status = 'COMPLETED' WHERE id = :app$q$, 'a3'),
  'HB005', 'ENCOUNTER_STATE_CONFLICT: a completed appointment needs a completed encounter%');
SELECT ec_test.check('Encounter COMPLETED while its appointment stays IN_EXAMINATION is refused (HB005)',
  ec_test.sql($q$UPDATE appointments SET status = 'IN_EXAMINATION' WHERE id = :app;
                INSERT INTO encounters (appointment_id, patient_id, physician_id) VALUES (:app, :pat, :staff);
                UPDATE encounters SET status = 'COMPLETED', completed_at = now() WHERE appointment_id = :app$q$, 'a3'),
  'HB005', 'ENCOUNTER_STATE_CONFLICT: the encounter is completed but its appointment is not');
SELECT ec_test.check('Appointment COMPLETED without any encounter is refused (HB005)',
  ec_test.sql($q$UPDATE appointments SET status = 'IN_EXAMINATION' WHERE id = :app;
                UPDATE appointments SET status = 'COMPLETED' WHERE id = :app$q$, 'a4'),
  'HB005', 'ENCOUNTER_STATE_CONFLICT:%');
SELECT ec_test.check('The check is deferred: the UPDATE itself is accepted, the error comes at commit',
  ec_test.sql($q$UPDATE appointments SET status = 'IN_EXAMINATION' WHERE id = :app;
                INSERT INTO encounters (appointment_id, patient_id, physician_id) VALUES (:app, :pat, :staff);
                UPDATE appointments SET status = 'COMPLETED' WHERE id = :app$q$, 'a3'),
  '00000', NULL, false);

-- ---------------------------------------------------------------------------- unchanged behaviour
SELECT ec_test.check('Cancelling a scheduled appointment is not affected',
  ec_test.sql($q$UPDATE appointments SET status = 'CANCELLED' WHERE id = :app$q$, 'a5'),
  '00000', NULL, true, 'rec');
SELECT ec_test.check('Moving a scheduled appointment is not affected',
  ec_test.sql($q$UPDATE appointments SET starts_at = starts_at + interval '2 hours', ends_at = ends_at + interval '2 hours'
                WHERE id = :app$q$, 'a6'),
  '00000', NULL, true, 'rec');
SELECT ec_test.check('V6 rule kept: a completed appointment cannot be cancelled (HB001)',
  ec_test.sql($q$UPDATE appointments SET status = 'IN_EXAMINATION' WHERE id = :app;
                INSERT INTO encounters (appointment_id, patient_id, physician_id) VALUES (:app, :pat, :staff);
                UPDATE appointments SET status = 'COMPLETED' WHERE id = :app;
                UPDATE encounters SET status = 'COMPLETED', completed_at = now() WHERE appointment_id = :app;
                SELECT hms_set_context((SELECT v FROM ec_test.ids WHERE k = 'rec'), NULL);
                UPDATE appointments SET status = 'CANCELLED' WHERE id = :app$q$, 'a1'),
  'HB001');
SELECT ec_test.check('Full patient deletion (with reason) after a completed examination is not blocked',
  ec_test.sql($q$UPDATE appointments SET status = 'IN_EXAMINATION' WHERE id = :app;
                INSERT INTO encounters (appointment_id, patient_id, physician_id) VALUES (:app, :pat, :staff);
                UPDATE appointments SET status = 'COMPLETED' WHERE id = :app;
                UPDATE encounters SET status = 'COMPLETED', completed_at = now() WHERE appointment_id = :app;
                SELECT hms_set_context((SELECT v FROM ec_test.ids WHERE k = 'adm'), NULL);
                SELECT hms_set_delete_reason('V13 test: full patient deletion');
                DELETE FROM patients WHERE id = :pat$q$, 'a1'),
  '00000');

-- ---------------------------------------------------------------------------- results
\pset tuples_only off
\echo
SELECT n, CASE WHEN passed THEN 'PASS' ELSE 'FAIL' END AS status, label, CASE WHEN passed THEN '' ELSE info END AS info
FROM ec_test.results ORDER BY n;
SELECT count(*) FILTER (WHERE passed) AS passed, count(*) FILTER (WHERE NOT passed) AS failed FROM ec_test.results \gset
\echo Passed: :passed  Failed: :failed
ROLLBACK;
SELECT :failed = 0 AS all_tests_passed \gset
\if :all_tests_passed
    \echo ALL TESTS PASSED
\else
    \echo SOME TESTS FAILED
    DO $$ BEGIN RAISE EXCEPTION 'encounter completion tests failed'; END $$;
\endif
