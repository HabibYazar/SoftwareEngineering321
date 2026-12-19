-- =============================================================================
-- HMS Community | acceptance tests for V16: laboratory catalog, requests and results
-- (#146; US-19 #144, US-20 #151, US-21 #158)
-- Run against a database migrated to V16 (without db/seed), as the migration owner:
--     psql -X -v ON_ERROR_STOP=1 -f db-tests/laboratory_tests.sql
-- Scenarios run as the backend role hms_app. Each scenario is undone after it runs.
-- Everything runs in ONE transaction that is rolled back at the end (no test data kept).
-- =============================================================================
\set ON_ERROR_STOP 1
\pset pager off
\pset tuples_only on
\pset footer off
BEGIN;

CREATE SCHEMA lb_test;
CREATE TABLE lb_test.results (n serial PRIMARY KEY, story text, label text, passed boolean, info text);
CREATE TABLE lb_test.ids (k text PRIMARY KEY, v uuid);

CREATE FUNCTION lb_test.ok(p_story text, p_label text, p_pass boolean, p_info text DEFAULT '') RETURNS void
    LANGUAGE sql AS $$ INSERT INTO lb_test.results (story, label, passed, info) VALUES (p_story, p_label, coalesce(p_pass, false), p_info) $$;

-- Replaces {key} placeholders with the ids of the setup, so the scenarios stay readable.
CREATE FUNCTION lb_test.sql(p_template text) RETURNS text
    LANGUAGE plpgsql STABLE AS $$
DECLARE
    v_sql text := p_template;
    r     record;
BEGIN
    FOR r IN SELECT k, v FROM lb_test.ids LOOP
        v_sql := replace(v_sql, '{' || r.k || '}', quote_literal(r.v) || '::uuid');
    END LOOP;
    RETURN v_sql;
END $$;

-- Runs p_sql as hms_app (actor: account p_actor) and expects SQLSTATE p_state ('00000' = success).
-- On success, p_verify (a boolean query, run as the owner) must return true. Optionally checks the
-- COLUMN diagnostic field and a LIKE pattern on MESSAGE. The scenario is always undone.
CREATE FUNCTION lb_test.check(p_story text, p_label text, p_sql text, p_state text, p_actor text DEFAULT 'doc',
                              p_verify text DEFAULT NULL, p_column text DEFAULT NULL,
                              p_message_like text DEFAULT NULL) RETURNS void
    LANGUAGE plpgsql AS $$
DECLARE
    v_actor   uuid := (SELECT v FROM lb_test.ids WHERE k = p_actor);
    v_sql     text := lb_test.sql(p_sql);
    v_verify  text := lb_test.sql(p_verify);
    v_ok      boolean := true;
    v_state   text;
    v_message text;
    v_column  text;
BEGIN
    BEGIN
        PERFORM hms_set_context(v_actor, NULL);
        EXECUTE 'SET LOCAL ROLE hms_app';
        EXECUTE v_sql;
        EXECUTE 'RESET ROLE';
        IF v_verify IS NOT NULL THEN
            EXECUTE v_verify INTO v_ok;
        END IF;
        RAISE EXCEPTION USING ERRCODE = 'TT000', MESSAGE = 'scenario passed, undo it';
    EXCEPTION WHEN OTHERS THEN
        GET STACKED DIAGNOSTICS v_state = RETURNED_SQLSTATE, v_message = MESSAGE_TEXT, v_column = COLUMN_NAME;
    END;
    EXECUTE 'RESET ROLE';
    IF v_state = 'TT000' THEN
        v_state := '00000';
        v_message := '';
    END IF;
    INSERT INTO lb_test.results (story, label, passed, info) VALUES (p_story, p_label,
        v_state = p_state AND coalesce(v_ok, false)
        AND (p_column IS NULL OR v_column = p_column)
        AND (p_message_like IS NULL OR v_message LIKE p_message_like),
        format('state=%s column=%s verify=%s message=%s', v_state, v_column, v_ok, left(v_message, 300)));
END $$;

-- ---------------------------------------------------------------------------- A. reference data and rules
SELECT lb_test.ok('NFR-04', 'The migration adds no lab request rows',
  (SELECT count(*) FROM lab_requests) = 0);
SELECT lb_test.ok('US-19', 'Catalog: 16 tests, each with a unit and a closed reference range',
  (SELECT count(*) FROM lab_tests WHERE btrim(unit) <> '' AND reference_low >= 0 AND reference_low < reference_high) = 16);
SELECT lb_test.ok('US-19', 'Catalog is readable but not writable by the backend role',
  has_table_privilege('hms_app', 'lab_tests', 'SELECT')
  AND NOT has_table_privilege('hms_app', 'lab_tests', 'INSERT')
  AND NOT has_table_privilege('hms_app', 'lab_tests', 'UPDATE')
  AND NOT has_table_privilege('hms_app', 'lab_tests', 'DELETE'));
SELECT lb_test.ok('US-19', 'Backend role can read, add and update lab requests, but not delete them',
  has_table_privilege('hms_app', 'lab_requests', 'SELECT')
  AND has_table_privilege('hms_app', 'lab_requests', 'INSERT')
  AND has_table_privilege('hms_app', 'lab_requests', 'UPDATE')
  AND NOT has_table_privilege('hms_app', 'lab_requests', 'DELETE'));
SELECT lb_test.ok('US-02', 'Physician: LAB_REQUEST_CREATE and LAB_RESULT_VIEW',
  (SELECT string_agg(p.code, ',' ORDER BY p.code) FROM role_permissions rp
     JOIN roles r ON r.id = rp.role_id JOIN permissions p ON p.id = rp.permission_id
    WHERE r.code = 'Physician' AND p.module = 'laboratory') = 'LAB_REQUEST_CREATE,LAB_RESULT_VIEW');
SELECT lb_test.ok('US-02', 'LabTechnician: LAB_RESULT_ENTER and LAB_WORKLIST_VIEW, nothing else',
  (SELECT string_agg(p.code, ',' ORDER BY p.code) FROM role_permissions rp
     JOIN roles r ON r.id = rp.role_id JOIN permissions p ON p.id = rp.permission_id
    WHERE r.code = 'LabTechnician') = 'LAB_RESULT_ENTER,LAB_WORKLIST_VIEW');
SELECT lb_test.ok('US-02', 'Administrator holds every permission, the new ones included',
  (SELECT count(*) FROM role_permissions rp JOIN roles r ON r.id = rp.role_id WHERE r.code = 'Administrator')
  = (SELECT count(*) FROM permissions));
-- V21 (#323): Doktor, Hekim'in izinleriyle başlar; laboratuvar izinleri de buna dahildir.
SELECT lb_test.ok('US-02', 'No other role gets a laboratory permission (Doctor starts with the Physician''s, V21)',
  NOT EXISTS (SELECT 1 FROM role_permissions rp
                JOIN roles r ON r.id = rp.role_id JOIN permissions p ON p.id = rp.permission_id
               WHERE p.module = 'laboratory' AND r.code NOT IN ('Administrator', 'Physician', 'Doctor', 'LabTechnician')));
SELECT lb_test.ok('US-06', 'field_rules.data_type equals the real column type for every lab_requests rule',
  (SELECT count(*) FROM field_rules r
     JOIN pg_attribute a ON a.attrelid = 'public.lab_requests'::regclass AND a.attname = r.column_name
                        AND format_type(a.atttypid, a.atttypmod) = r.data_type
    WHERE r.table_name = 'lab_requests') = 3);
SELECT lb_test.ok('US-03', 'Audit entity type LAB_REQUEST and error code HB007 (409) exist',
  EXISTS (SELECT 1 FROM audit_entity_types WHERE code = 'LAB_REQUEST' AND table_name = 'lab_requests')
  AND EXISTS (SELECT 1 FROM hms_error_codes WHERE sqlstate = 'HB007' AND name = 'LAB_REQUEST_STATE_CONFLICT' AND http_status = 409));

-- ---------------------------------------------------------------------------- setup (trusted, synthetic)
-- Physician "doc" has two examinations of patient "pat": e1 is active, e2 is completed.
--   r1: GLU requested on e1 (pending)
--   r3: CRP requested on e1, result 12 mg/L entered (HIGH)
--   r2: HGB requested on e2 while it was active (pending, examination now completed)
SELECT set_config('hms.trusted_op', 'migration', true);
DO $$
DECLARE v_dep uuid; v_staff uuid; v_acc uuid; v_doc uuid; v_lab uuid; v_pat uuid; v_pat2 uuid;
        v_app uuid; v_enc uuid; v_req uuid; v_day timestamptz; i int; r record;
BEGIN
    INSERT INTO departments (name) VALUES ('Test Laboratuvar Dahiliye') RETURNING id INTO v_dep;
    FOR r IN SELECT * FROM (VALUES ('doc', 'Physician', 'Hekim', 'a'), ('doc2', 'Physician', 'Hekimiki', 'b'),
                                   ('lab', 'LabTechnician', 'Laborant', 'c'), ('rec', 'Receptionist', 'Resepsiyon', 'd'),
                                   ('adm', 'Administrator', 'Yonetici', 'e')) t(k, role, last, ch) LOOP
        INSERT INTO staff_members (role_id, first_name, last_name)
        SELECT id, 'Test', r.last FROM roles WHERE code = r.role RETURNING id INTO v_staff;
        INSERT INTO user_accounts (staff_member_id, username, password_hash)
        VALUES (v_staff, 'lbtest.' || r.k, '$2a$10$' || repeat(r.ch, 53)) RETURNING id INTO v_acc;
        INSERT INTO lb_test.ids VALUES (r.k, v_acc), (r.k || 'staff', v_staff);
    END LOOP;
    v_doc := (SELECT v FROM lb_test.ids WHERE k = 'docstaff');
    v_lab := (SELECT v FROM lb_test.ids WHERE k = 'labstaff');
    INSERT INTO doctor_departments (staff_member_id, department_id) VALUES (v_doc, v_dep);
    INSERT INTO physician_working_hours (staff_member_id, day_of_week, starts_at, ends_at)
    SELECT v_doc, d, TIME '08:00', TIME '17:00' FROM generate_series(1, 7) d;
    INSERT INTO patients (national_id, first_name, last_name, date_of_birth, gender, phone, address, condition_level)
    VALUES ('90000000016', 'Test', 'Hasta', DATE '1985-06-15', 'Female', '+90 555 000 00 16', 'Test adresi', 'MILD')
    RETURNING id INTO v_pat;
    INSERT INTO patients (national_id, first_name, last_name, date_of_birth, gender, phone, address, condition_level)
    VALUES ('90000000024', 'Diger', 'Hasta', DATE '1979-03-02', 'Male', '+90 555 000 00 24', 'Test adresi', 'MILD')
    RETURNING id INTO v_pat2;
    -- Two appointments tomorrow from 10:00 (hospital time); both examinations are started.
    v_day := (date_trunc('day', now() AT TIME ZONE 'Europe/Istanbul') + interval '1 day 10 hours') AT TIME ZONE 'Europe/Istanbul';
    FOR i IN 1..2 LOOP
        INSERT INTO appointments (patient_id, physician_id, starts_at, ends_at)
        VALUES (v_pat, v_doc, v_day + (i - 1) * interval '15 minutes', v_day + i * interval '15 minutes')
        RETURNING id INTO v_app;
        UPDATE appointments SET status = 'IN_EXAMINATION' WHERE id = v_app;
        INSERT INTO encounters (appointment_id, patient_id, physician_id) VALUES (v_app, v_pat, v_doc) RETURNING id INTO v_enc;
        INSERT INTO lb_test.ids VALUES ('a' || i, v_app), ('e' || i, v_enc);
    END LOOP;
    v_enc := (SELECT v FROM lb_test.ids WHERE k = 'e1');
    INSERT INTO lab_requests (encounter_id, patient_id, test_code) VALUES (v_enc, v_pat, 'GLU') RETURNING id INTO v_req;
    INSERT INTO lb_test.ids VALUES ('r1', v_req);
    INSERT INTO lab_requests (encounter_id, patient_id, test_code) VALUES (v_enc, v_pat, 'CRP') RETURNING id INTO v_req;
    INSERT INTO lb_test.ids VALUES ('r3', v_req);
    UPDATE lab_requests SET result_value = 12, resulted_by = v_lab WHERE id = v_req;
    v_enc := (SELECT v FROM lb_test.ids WHERE k = 'e2');
    INSERT INTO lab_requests (encounter_id, patient_id, test_code) VALUES (v_enc, v_pat, 'HGB') RETURNING id INTO v_req;
    INSERT INTO lb_test.ids VALUES ('r2', v_req);
    UPDATE appointments SET status = 'COMPLETED' WHERE id = (SELECT v FROM lb_test.ids WHERE k = 'a2');
    UPDATE encounters SET status = 'COMPLETED', completed_at = now() WHERE id = v_enc;
    INSERT INTO lb_test.ids VALUES ('pat', v_pat), ('pat2', v_pat2);
END $$;
SELECT set_config('hms.trusted_op', '', true);

-- ---------------------------------------------------------------------------- B. US-19 request tests
SELECT lb_test.check('US-19', 'Assigned physician requests a catalog test in an active examination; it starts as REQUESTED',
  $q$INSERT INTO lab_requests (encounter_id, patient_id, test_code) VALUES ({e1}, {pat}, 'HGB')$q$, '00000', 'doc',
  $q$SELECT status = 'REQUESTED' AND num_nonnulls(result_value, result_note, result_flag, unit, completed_at, resulted_by) = 0
     FROM lab_requests WHERE encounter_id = {e1} AND test_code = 'HGB'$q$);
SELECT lb_test.check('US-19', 'Several tests can be requested in one examination',
  $q$INSERT INTO lab_requests (encounter_id, patient_id, test_code) VALUES ({e1}, {pat}, 'WBC'), ({e1}, {pat}, 'PLT')$q$, '00000', 'doc',
  $q$SELECT count(*) = 3 FROM lab_requests WHERE encounter_id = {e1} AND status = 'REQUESTED'$q$);
SELECT lb_test.check('US-19', 'A test outside the catalog is refused (23503)',
  $q$INSERT INTO lab_requests (encounter_id, patient_id, test_code) VALUES ({e1}, {pat}, 'XYZ')$q$, '23503');
SELECT lb_test.check('US-19', 'A missing test is a field error (HV001 on test_code)',
  $q$INSERT INTO lab_requests (encounter_id, patient_id, test_code) VALUES ({e1}, {pat}, NULL)$q$, 'HV001', 'doc', NULL, 'test_code');
SELECT lb_test.check('US-19', 'A request for a completed examination is refused (HB005)',
  $q$INSERT INTO lab_requests (encounter_id, patient_id, test_code) VALUES ({e2}, {pat}, 'TSH')$q$, 'HB005', 'doc', NULL, NULL,
  'ENCOUNTER_STATE_CONFLICT: laboratory tests can only be requested during an active examination');
SELECT lb_test.check('US-19', 'A request is refused once the examination is completed in the same transaction (HB005)',
  $q$UPDATE appointments SET status = 'COMPLETED' WHERE id = {a1};
     UPDATE encounters SET status = 'COMPLETED', completed_at = now() WHERE id = {e1};
     INSERT INTO lab_requests (encounter_id, patient_id, test_code) VALUES ({e1}, {pat}, 'TSH')$q$, 'HB005');
SELECT lb_test.check('US-19', 'A request for an unknown examination is refused (23503)',
  $q$INSERT INTO lab_requests (encounter_id, patient_id, test_code) VALUES (gen_random_uuid(), {pat}, 'TSH')$q$, '23503');
SELECT lb_test.check('US-19', 'A request cannot name a patient other than the examination''s (23503)',
  $q$INSERT INTO lab_requests (encounter_id, patient_id, test_code) VALUES ({e1}, {pat2}, 'TSH')$q$, '23503');
SELECT lb_test.check('US-19', 'Another physician cannot request tests for this examination (HC002)',
  $q$INSERT INTO lab_requests (encounter_id, patient_id, test_code) VALUES ({e1}, {pat}, 'TSH')$q$, 'HC002', 'doc2');
SELECT lb_test.check('US-19', 'A lab technician cannot request tests (HA403)',
  $q$INSERT INTO lab_requests (encounter_id, patient_id, test_code) VALUES ({e1}, {pat}, 'TSH')$q$, 'HA403', 'lab');
SELECT lb_test.check('US-19', 'A receptionist cannot request tests (HA403)',
  $q$INSERT INTO lab_requests (encounter_id, patient_id, test_code) VALUES ({e1}, {pat}, 'TSH')$q$, 'HA403', 'rec');
SELECT lb_test.check('US-19', 'The same test cannot be pending twice in one examination (23505)',
  $q$INSERT INTO lab_requests (encounter_id, patient_id, test_code) VALUES ({e1}, {pat}, 'GLU')$q$, '23505');
SELECT lb_test.check('US-19', 'A test can be requested again once its previous result is in',
  $q$INSERT INTO lab_requests (encounter_id, patient_id, test_code) VALUES ({e1}, {pat}, 'CRP')$q$, '00000', 'doc',
  $q$SELECT count(*) = 2 FROM lab_requests WHERE encounter_id = {e1} AND test_code = 'CRP'$q$);
SELECT lb_test.check('US-19', 'A new request cannot be created as COMPLETED (HB007)',
  $q$INSERT INTO lab_requests (encounter_id, patient_id, test_code, status) VALUES ({e1}, {pat}, 'TSH', 'COMPLETED')$q$, 'HB007');
SELECT lb_test.check('US-19', 'A new request cannot carry a result (HB007)',
  $q$INSERT INTO lab_requests (encounter_id, patient_id, test_code, result_value) VALUES ({e1}, {pat}, 'TSH', 2)$q$, 'HB007');
SELECT lb_test.check('US-15', 'Pending lab requests do not block completing the examination (V13 check fired)',
  $q$UPDATE appointments SET status = 'COMPLETED' WHERE id = {a1};
     UPDATE encounters SET status = 'COMPLETED', completed_at = now() WHERE id = {e1};
     SET CONSTRAINTS trg_95_appointments_completion, trg_95_encounters_completion IMMEDIATE$q$, '00000');

-- ---------------------------------------------------------------------------- C. US-20 worklist and results
SELECT lb_test.check('US-20', 'Worklist: pending requests are listed with patient and test name',
  $q$SELECT count(*) FROM lab_requests r JOIN patients p ON p.id = r.patient_id
       JOIN lab_tests t ON t.code = r.test_code WHERE r.status = 'REQUESTED'$q$, '00000', 'lab',
  $q$SELECT array_agg(p.first_name || ' ' || p.last_name || ' / ' || t.name_en ORDER BY t.code)
            = ARRAY['Test Hasta / Fasting glucose', 'Test Hasta / Hemoglobin']
     FROM lab_requests r JOIN patients p ON p.id = r.patient_id JOIN lab_tests t ON t.code = r.test_code
     WHERE r.status = 'REQUESTED'$q$);
SELECT lb_test.check('US-20', 'Entering a result completes the request; unit, range, flag, technician and time are set',
  $q$UPDATE lab_requests SET result_value = 85 WHERE id = {r1}$q$, '00000', 'lab',
  $q$SELECT status = 'COMPLETED' AND result_flag = 'NORMAL' AND unit = 'mg/dL' AND reference_low = 70
            AND reference_high = 99 AND resulted_by = {labstaff} AND completed_at IS NOT NULL
     FROM lab_requests WHERE id = {r1}$q$);
SELECT lb_test.check('US-20', 'A value above the range is flagged HIGH',
  $q$UPDATE lab_requests SET result_value = 130 WHERE id = {r1}$q$, '00000', 'lab',
  $q$SELECT result_flag = 'HIGH' FROM lab_requests WHERE id = {r1}$q$);
SELECT lb_test.check('US-20', 'A value below the range is flagged LOW',
  $q$UPDATE lab_requests SET result_value = 50 WHERE id = {r1}$q$, '00000', 'lab',
  $q$SELECT result_flag = 'LOW' FROM lab_requests WHERE id = {r1}$q$);
SELECT lb_test.check('US-20', 'The range is closed: a value equal to the upper bound is NORMAL',
  $q$UPDATE lab_requests SET result_value = 99 WHERE id = {r1}$q$, '00000', 'lab',
  $q$SELECT result_flag = 'NORMAL' FROM lab_requests WHERE id = {r1}$q$);
SELECT lb_test.check('US-20', 'The range is closed: a value equal to the lower bound is NORMAL',
  $q$UPDATE lab_requests SET result_value = 70 WHERE id = {r1}$q$, '00000', 'lab',
  $q$SELECT result_flag = 'NORMAL' FROM lab_requests WHERE id = {r1}$q$);
SELECT lb_test.check('US-20', 'Flag, status, unit and range sent by the client are ignored',
  $q$UPDATE lab_requests SET result_value = 150, result_flag = 'NORMAL', status = 'COMPLETED', unit = 'g/L',
                             reference_high = 1000 WHERE id = {r1}$q$, '00000', 'lab',
  $q$SELECT result_flag = 'HIGH' AND unit = 'mg/dL' AND reference_high = 99 FROM lab_requests WHERE id = {r1}$q$);
SELECT lb_test.check('US-20', 'A result can be entered after the examination is completed',
  $q$UPDATE lab_requests SET result_value = 13.5, result_note = 'Hemolysis not observed.' WHERE id = {r2}$q$, '00000', 'lab',
  $q$SELECT status = 'COMPLETED' AND result_flag = 'NORMAL' AND unit = 'g/dL' FROM lab_requests WHERE id = {r2}$q$);
SELECT lb_test.check('US-20', 'A result cannot be entered twice (HB007)',
  $q$UPDATE lab_requests SET result_value = 3 WHERE id = {r3}$q$, 'HB007', 'lab', NULL, NULL,
  'LAB_REQUEST_STATE_CONFLICT: the result has already been entered');
SELECT lb_test.check('US-20', 'A physician cannot enter results (HA403)',
  $q$UPDATE lab_requests SET result_value = 85 WHERE id = {r1}$q$, 'HA403', 'doc');
SELECT lb_test.check('US-20', 'A result value is required (HV001 on result_value)',
  $q$UPDATE lab_requests SET result_note = 'Sample received.' WHERE id = {r1}$q$, 'HV001', 'lab', NULL, 'result_value');
SELECT lb_test.check('US-20', 'A negative value is refused (23514)',
  $q$UPDATE lab_requests SET result_value = -1 WHERE id = {r1}$q$, '23514', 'lab');
SELECT lb_test.check('US-20', 'A value with more than 4 decimals is refused (23514)',
  $q$UPDATE lab_requests SET result_value = 1.23456 WHERE id = {r1}$q$, '23514', 'lab');
SELECT lb_test.check('US-20', 'The result note is limited to 500 characters (HV001 on result_note)',
  $q$UPDATE lab_requests SET result_value = 85, result_note = repeat('x', 501) WHERE id = {r1}$q$, 'HV001', 'lab', NULL, 'result_note');
SELECT lb_test.check('US-20', 'A blank result note is stored as no note',
  $q$UPDATE lab_requests SET result_value = 85, result_note = '   ' WHERE id = {r1}$q$, '00000', 'lab',
  $q$SELECT result_note IS NULL AND status = 'COMPLETED' FROM lab_requests WHERE id = {r1}$q$);
SELECT lb_test.check('US-20', 'Result entry cannot move the request to another test (HC001)',
  $q$UPDATE lab_requests SET result_value = 85, test_code = 'TSH' WHERE id = {r1}$q$, 'HC001', 'lab');
SELECT lb_test.check('US-03', 'The audit record keeps field names and the patient, not the result value or note',
  $q$UPDATE lab_requests SET result_value = 123.4567, result_note = 'Synthetic note 4711' WHERE id = {r1}$q$, '00000', 'lab',
  $q$SELECT (l.details -> 'fields') ? 'result_value' AND l.details ->> 'patientId' = {pat}::text
            AND l.details::text NOT LIKE '%123.4567%' AND l.details::text NOT LIKE '%4711%'
     FROM audit_log l JOIN audit_actions a ON a.id = l.action_id
     WHERE a.code = 'RECORD_UPDATE' AND l.entity_id = {r1} ORDER BY l.id DESC LIMIT 1$q$);

-- ---------------------------------------------------------------------------- D. US-21 results under the examination
SELECT lb_test.check('US-21', 'Completed results are listed under their examination with unit, range and flag',
  $q$SELECT count(*) FROM lab_requests r JOIN lab_tests t ON t.code = r.test_code
     WHERE r.encounter_id = {e1} AND r.status = 'COMPLETED'$q$, '00000', 'doc',
  $q$SELECT count(*) = 1 AND bool_and(test_code = 'CRP' AND result_value = 12 AND unit = 'mg/L' AND reference_low = 0
                                      AND reference_high = 5 AND result_flag = 'HIGH')
     FROM lab_requests WHERE encounter_id = {e1} AND status = 'COMPLETED'$q$);

-- ---------------------------------------------------------------------------- E. deletion
SELECT lb_test.check('NFR', 'Lab requests cannot be deleted directly by the backend role (42501)',
  $q$DELETE FROM lab_requests WHERE id = {r1}$q$, '42501', 'adm');
SELECT lb_test.check('NFR', 'Full patient deletion (with reason) also removes the patient''s lab requests',
  $q$SELECT hms_set_delete_reason('V16 test: full patient deletion');
     DELETE FROM patients WHERE id = {pat}$q$, '00000', 'adm',
  $q$SELECT NOT EXISTS (SELECT 1 FROM lab_requests WHERE patient_id = {pat})$q$);

-- ---------------------------------------------------------------------------- results
\pset tuples_only off
\echo
SELECT n, story, CASE WHEN passed THEN 'PASS' ELSE 'FAIL' END AS status, label, CASE WHEN passed THEN '' ELSE info END AS info
FROM lb_test.results ORDER BY n;
SELECT count(*) FILTER (WHERE passed) AS passed, count(*) FILTER (WHERE NOT passed) AS failed FROM lb_test.results \gset
\echo Passed: :passed  Failed: :failed
ROLLBACK;
SELECT :failed = 0 AS all_tests_passed \gset
\if :all_tests_passed
    \echo ALL TESTS PASSED
\else
    \echo SOME TESTS FAILED
    DO $$ BEGIN RAISE EXCEPTION 'laboratory tests failed'; END $$;
\endif
