-- =============================================================================
-- HMS Community | acceptance tests for V18: admit and discharge patients (US-23, #173)
-- Updated for V19 (US-24): the nurse also admits and discharges; discharge leaves the bed CLEANING.
-- Run against a database migrated to V19 or later (without db/seed), as the migration owner:
--     psql -X -v ON_ERROR_STOP=1 -f db-tests/admissions_tests.sql
-- Scenarios run as the backend role hms_app. Each scenario is undone after it runs.
-- Everything runs in ONE transaction that is rolled back at the end (no test data kept).
-- =============================================================================
\set ON_ERROR_STOP 1
\pset pager off
\pset tuples_only on
\pset footer off
BEGIN;

CREATE SCHEMA ad_test;
CREATE TABLE ad_test.results (n serial PRIMARY KEY, story text, label text, passed boolean, info text);
CREATE TABLE ad_test.ids (k text PRIMARY KEY, v uuid);

CREATE FUNCTION ad_test.ok(p_story text, p_label text, p_pass boolean, p_info text DEFAULT '') RETURNS void
    LANGUAGE sql AS $$ INSERT INTO ad_test.results (story, label, passed, info) VALUES (p_story, p_label, coalesce(p_pass, false), p_info) $$;

CREATE FUNCTION ad_test.id(p_key text) RETURNS uuid
    LANGUAGE sql STABLE AS $$ SELECT v FROM ad_test.ids WHERE k = p_key $$;

-- Replaces {key} placeholders with the ids of the setup.
CREATE FUNCTION ad_test.sql(p_template text) RETURNS text
    LANGUAGE plpgsql STABLE AS $$
DECLARE
    v_sql text := p_template;
    r     record;
BEGIN
    FOR r IN SELECT k, v FROM ad_test.ids LOOP
        v_sql := replace(v_sql, '{' || r.k || '}', quote_literal(r.v) || '::uuid');
    END LOOP;
    RETURN v_sql;
END $$;

-- Runs p_sql as hms_app (actor: account p_actor) and expects SQLSTATE p_state ('00000' = success).
-- On success, p_verify (run as the owner) must return true.
CREATE FUNCTION ad_test.check(p_story text, p_label text, p_sql text, p_state text, p_actor text DEFAULT 'doc',
                              p_verify text DEFAULT NULL) RETURNS void
    LANGUAGE plpgsql AS $$
DECLARE
    v_sql     text := ad_test.sql(p_sql);
    v_verify  text := ad_test.sql(p_verify);
    v_ok      boolean := true;
    v_state   text;
    v_message text;
BEGIN
    BEGIN
        PERFORM hms_set_context(ad_test.id(p_actor), NULL);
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
    INSERT INTO ad_test.results (story, label, passed, info) VALUES (p_story, p_label,
        v_state = p_state AND coalesce(v_ok, false),
        format('state=%s verify=%s message=%s', v_state, v_ok, left(v_message, 300)));
END $$;

-- ---------------------------------------------------------------------------- A. schema and permissions
SELECT ad_test.ok('US-23', 'ADMISSION_MANAGE (admit, discharge): Administrator, Nurse (V19) and Physician',
  (SELECT string_agg(r.code, ',' ORDER BY r.code) FROM role_permissions rp
     JOIN roles r ON r.id = rp.role_id JOIN permissions p ON p.id = rp.permission_id
    WHERE p.code = 'ADMISSION_MANAGE' AND r.code <> 'Doctor') = 'Administrator,Nurse,Physician');
SELECT ad_test.ok('US-23', 'ADMISSION_VIEW: Administrator, Nurse, Physician and Receptionist',
  (SELECT string_agg(r.code, ',' ORDER BY r.code) FROM role_permissions rp
     JOIN roles r ON r.id = rp.role_id JOIN permissions p ON p.id = rp.permission_id
    WHERE p.code = 'ADMISSION_VIEW' AND r.code <> 'Doctor') = 'Administrator,Nurse,Physician,Receptionist');
SELECT ad_test.ok('US-03', 'Audit entity type ADMISSION and error codes HB008, HB009 (409) exist',
  EXISTS (SELECT 1 FROM audit_entity_types WHERE code = 'ADMISSION' AND table_name = 'admissions')
  AND (SELECT count(*) FROM hms_error_codes
        WHERE (sqlstate, name, http_status) IN (('HB008', 'BED_NOT_AVAILABLE', 409), ('HB009', 'ADMISSION_STATE_CONFLICT', 409))) = 2);
SELECT ad_test.ok('US-23', 'One active admission per bed and per patient is backed by unique indexes',
  (SELECT count(*) FROM pg_indexes
    WHERE tablename = 'admissions' AND indexdef LIKE 'CREATE UNIQUE INDEX%WHERE (discharged_at IS NULL)'
      AND indexname IN ('uq_admissions_active_bed', 'uq_admissions_active_patient')) = 2);
SELECT ad_test.ok('NFR', 'Backend role: read, insert and update admissions; no delete',
  has_table_privilege('hms_app', 'admissions', 'SELECT') AND has_table_privilege('hms_app', 'admissions', 'INSERT')
  AND has_table_privilege('hms_app', 'admissions', 'UPDATE') AND NOT has_table_privilege('hms_app', 'admissions', 'DELETE'));

-- ---------------------------------------------------------------------------- setup (trusted, synthetic)
-- Ward w1 (in use): b1 free, b2 free, b3 marked occupied without an admission. Ward w2 (closed): b4 free.
-- Patients pat, pat2, pat3. Admission ad1: pat2 in b2, admitted by doc.
SELECT set_config('hms.trusted_op', 'migration', true);
DO $$
DECLARE v_staff uuid; v_acc uuid; v_id uuid; r record;
BEGIN
    FOR r IN SELECT * FROM (VALUES ('doc', 'Physician', 'Hekim', 'a'), ('doc2', 'Physician', 'Hekimiki', 'b'),
                                   ('nurse', 'Nurse', 'Hemsire', 'c'), ('rec', 'Receptionist', 'Resepsiyon', 'd'),
                                   ('lab', 'LabTechnician', 'Laborant', 'e'), ('adm', 'Administrator', 'Yonetici', 'f')) t(k, role, last, ch) LOOP
        INSERT INTO staff_members (role_id, first_name, last_name)
        SELECT id, 'Test', r.last FROM roles WHERE code = r.role RETURNING id INTO v_staff;
        INSERT INTO user_accounts (staff_member_id, username, password_hash)
        VALUES (v_staff, 'adtest.' || r.k, '$2a$10$' || repeat(r.ch, 53)) RETURNING id INTO v_acc;
        INSERT INTO ad_test.ids VALUES (r.k, v_acc), (r.k || 'staff', v_staff);
    END LOOP;

    INSERT INTO hospital_wards (name) VALUES ('Test Yatis Servisi') RETURNING id INTO v_id;
    INSERT INTO ad_test.ids VALUES ('w1', v_id);
    INSERT INTO hospital_wards (name, is_active) VALUES ('Test Kapali Servis', false) RETURNING id INTO v_id;
    INSERT INTO ad_test.ids VALUES ('w2', v_id);
    FOR r IN SELECT * FROM (VALUES ('b1', 'w1', 'T-01', false), ('b2', 'w1', 'T-02', false),
                                   ('b3', 'w1', 'T-03', true),  ('b4', 'w2', 'K-01', false)) t(k, ward, label, occupied) LOOP
        INSERT INTO hospital_beds (ward_id, label, occupied) VALUES (ad_test.id(r.ward), r.label, r.occupied) RETURNING id INTO v_id;
        INSERT INTO ad_test.ids VALUES (r.k, v_id);
    END LOOP;

    FOR r IN SELECT * FROM (VALUES ('pat', '90000000067', 'Bir'), ('pat2', '90000000075', 'Iki'),
                                   ('pat3', '90000000083', 'Uc')) t(k, nid, last) LOOP
        INSERT INTO patients (national_id, first_name, last_name, date_of_birth, gender, phone, address, condition_level)
        VALUES (r.nid, 'Yatis', r.last, DATE '1980-04-12', 'Female', '+90 555 000 01 00', 'Test adresi', 'MILD')
        RETURNING id INTO v_id;
        INSERT INTO ad_test.ids VALUES (r.k, v_id);
    END LOOP;

    INSERT INTO admissions (patient_id, bed_id, admitted_by)
    VALUES (ad_test.id('pat2'), ad_test.id('b2'), ad_test.id('docstaff')) RETURNING id INTO v_id;
    INSERT INTO ad_test.ids VALUES ('ad1', v_id);
END $$;
SELECT set_config('hms.trusted_op', '', true);

SELECT ad_test.ok('US-23', 'Setup: the admitted patient''s bed is occupied',
  (SELECT occupied FROM hospital_beds WHERE id = ad_test.id('b2')));

-- ---------------------------------------------------------------------------- B. admission (criterion 1)
SELECT ad_test.check('US-23', 'Physician admits a patient to a free bed; the bed becomes occupied',
  $q$INSERT INTO admissions (patient_id, bed_id) VALUES ({pat}, {b1})$q$, '00000', 'doc',
  $q$SELECT b.occupied AND a.admitted_by = {docstaff} AND a.discharged_at IS NULL
            AND a.admitted_at > now() - interval '1 minute'
       FROM admissions a JOIN hospital_beds b ON b.id = a.bed_id
      WHERE a.patient_id = {pat}$q$);
SELECT ad_test.check('US-23', 'Admission time and admitting staff come from the database, not the client',
  $q$INSERT INTO admissions (patient_id, bed_id, admitted_at, admitted_by) VALUES ({pat}, {b1}, '2020-01-01', {nursestaff})$q$,
  '00000', 'doc',
  $q$SELECT admitted_by = {docstaff} AND admitted_at > now() - interval '1 minute' FROM admissions WHERE patient_id = {pat}$q$);
SELECT ad_test.check('US-23', 'A bed with an active admission is refused (HB008)',
  $q$INSERT INTO admissions (patient_id, bed_id) VALUES ({pat}, {b2})$q$, 'HB008');
SELECT ad_test.check('US-23', 'A bed marked occupied is refused (HB008)',
  $q$INSERT INTO admissions (patient_id, bed_id) VALUES ({pat}, {b3})$q$, 'HB008');
SELECT ad_test.check('US-23', 'A bed in a ward that is not in use is refused (HB008)',
  $q$INSERT INTO admissions (patient_id, bed_id) VALUES ({pat}, {b4})$q$, 'HB008');
SELECT ad_test.check('US-23', 'A patient who is already admitted cannot take a second bed (HB009)',
  $q$INSERT INTO admissions (patient_id, bed_id) VALUES ({pat2}, {b1})$q$, 'HB009');
SELECT ad_test.check('US-23', 'A new admission cannot start as discharged (HB009)',
  $q$INSERT INTO admissions (patient_id, bed_id, discharged_at, discharged_by) VALUES ({pat}, {b1}, now(), {docstaff})$q$, 'HB009');
SELECT ad_test.check('US-23', 'An unknown bed is refused (23503)',
  $q$INSERT INTO admissions (patient_id, bed_id) VALUES ({pat}, gen_random_uuid())$q$, '23503');
SELECT ad_test.check('US-23', 'A missing bed is a field error (HV001)',
  $q$INSERT INTO admissions (patient_id, bed_id) VALUES ({pat}, NULL)$q$, 'HV001');
SELECT ad_test.check('US-24', 'A nurse can admit (V19)',
  $q$INSERT INTO admissions (patient_id, bed_id) VALUES ({pat}, {b1})$q$, '00000', 'nurse',
  $q$SELECT admitted_by = {nursestaff} FROM admissions WHERE patient_id = {pat}$q$);
SELECT ad_test.check('US-23', 'A receptionist cannot admit (HA403)',
  $q$INSERT INTO admissions (patient_id, bed_id) VALUES ({pat}, {b1})$q$, 'HA403', 'rec');
SELECT ad_test.check('US-23', 'A lab technician cannot admit (HA403)',
  $q$INSERT INTO admissions (patient_id, bed_id) VALUES ({pat}, {b1})$q$, 'HA403', 'lab');
SELECT ad_test.check('FR-00.2', 'The Administrator can admit',
  $q$INSERT INTO admissions (patient_id, bed_id) VALUES ({pat}, {b1})$q$, '00000', 'adm',
  $q$SELECT admitted_by = {admstaff} FROM admissions WHERE patient_id = {pat}$q$);

-- ---------------------------------------------------------------------------- C. discharge (criterion 2)
SELECT ad_test.check('US-23', 'Discharge records the date and frees the bed for cleaning (any physician)',
  $q$UPDATE admissions SET discharged_at = '2020-01-01' WHERE id = {ad1}$q$, '00000', 'doc2',
  $q$SELECT a.discharged_at > now() - interval '1 minute' AND a.discharged_by = {doc2staff} AND NOT b.occupied
            AND b.status = 'CLEANING'
       FROM admissions a JOIN hospital_beds b ON b.id = a.bed_id
      WHERE a.id = {ad1}$q$);
SELECT ad_test.check('US-24', 'A bed waiting for cleaning cannot take a patient (HB008)',
  $q$UPDATE admissions SET discharged_at = now() WHERE id = {ad1};
     INSERT INTO admissions (patient_id, bed_id) VALUES ({pat3}, {b2})$q$, 'HB008', 'doc');
SELECT ad_test.check('US-23', 'After discharge and cleaning the bed can take another patient',
  $q$UPDATE admissions SET discharged_at = now() WHERE id = {ad1};
     UPDATE hospital_beds SET status = 'AVAILABLE' WHERE id = {b2};
     INSERT INTO admissions (patient_id, bed_id) VALUES ({pat3}, {b2})$q$, '00000', 'nurse',
  $q$SELECT (SELECT occupied FROM hospital_beds WHERE id = {b2})
            AND EXISTS (SELECT 1 FROM admissions WHERE patient_id = {pat3} AND bed_id = {b2} AND discharged_at IS NULL)$q$);
SELECT ad_test.check('US-23', 'A discharged patient can be admitted again',
  $q$UPDATE admissions SET discharged_at = now() WHERE id = {ad1};
     INSERT INTO admissions (patient_id, bed_id) VALUES ({pat2}, {b1})$q$, '00000', 'doc',
  $q$SELECT count(*) = 2 FROM admissions WHERE patient_id = {pat2}$q$);
SELECT ad_test.check('US-23', 'A second discharge is refused (HB009)',
  $q$UPDATE admissions SET discharged_at = now() WHERE id = {ad1};
     UPDATE admissions SET discharged_at = now() WHERE id = {ad1}$q$, 'HB009');
SELECT ad_test.check('US-23', 'An admission cannot move to another bed (HC001)',
  $q$UPDATE admissions SET bed_id = {b1} WHERE id = {ad1}$q$, 'HC001');
SELECT ad_test.check('US-24', 'A nurse can discharge (V19)',
  $q$UPDATE admissions SET discharged_at = now() WHERE id = {ad1}$q$, '00000', 'nurse',
  $q$SELECT discharged_by = {nursestaff} FROM admissions WHERE id = {ad1}$q$);
SELECT ad_test.check('US-23', 'A receptionist cannot discharge (HA403)',
  $q$UPDATE admissions SET discharged_at = now() WHERE id = {ad1}$q$, 'HA403', 'rec');
SELECT ad_test.check('US-23', 'Nurse and receptionist can read admissions (view only)',
  $q$SELECT count(*) FROM admissions; SELECT hms_set_context({rec}, NULL); SELECT count(*) FROM admissions$q$, '00000', 'nurse');

-- ---------------------------------------------------------------------------- D. audit (criterion 3)
SELECT ad_test.check('US-03', 'Admission is written to the audit log (RECORD_CREATE, ADMISSION, patient)',
  $q$INSERT INTO admissions (patient_id, bed_id) VALUES ({pat}, {b1})$q$, '00000', 'doc',
  $q$SELECT EXISTS (SELECT 1 FROM audit_log l
                      JOIN audit_actions a ON a.id = l.action_id
                      JOIN audit_entity_types t ON t.id = l.entity_type_id
                      JOIN admissions ad ON ad.id = l.entity_id
                     WHERE a.code = 'RECORD_CREATE' AND t.code = 'ADMISSION' AND ad.patient_id = {pat}
                       AND l.details ->> 'patientId' = {pat}::text)$q$);
SELECT ad_test.check('US-03', 'Discharge is written to the audit log (RECORD_UPDATE with discharged_at)',
  $q$UPDATE admissions SET discharged_at = now() WHERE id = {ad1}$q$, '00000', 'doc',
  $q$SELECT (l.details -> 'fields') ? 'discharged_at' AND l.details ->> 'patientId' = {pat2}::text
       FROM audit_log l JOIN audit_actions a ON a.id = l.action_id
      WHERE a.code = 'RECORD_UPDATE' AND l.entity_id = {ad1} ORDER BY l.id DESC LIMIT 1$q$);

-- ---------------------------------------------------------------------------- E. deletion and bed safety
SELECT ad_test.check('NFR', 'Admissions cannot be deleted directly by the backend role (42501)',
  $q$DELETE FROM admissions WHERE id = {ad1}$q$, '42501', 'adm');
SELECT ad_test.check('NFR', 'Full patient deletion (with reason) removes the admission and frees the bed for cleaning',
  $q$SELECT hms_set_delete_reason('V18 test: full patient deletion');
     DELETE FROM patients WHERE id = {pat2}$q$, '00000', 'adm',
  $q$SELECT NOT EXISTS (SELECT 1 FROM admissions WHERE patient_id = {pat2})
            AND (SELECT NOT occupied AND status = 'CLEANING' FROM hospital_beds WHERE id = {b2})$q$);
SELECT ad_test.check('US-24', 'Occupancy cannot be changed directly, not even by the Administrator (HB010)',
  $q$UPDATE hospital_beds SET occupied = false WHERE id = {b2}$q$, 'HB010', 'adm');

-- ---------------------------------------------------------------------------- results
\pset tuples_only off
\echo
SELECT n, story, CASE WHEN passed THEN 'PASS' ELSE 'FAIL' END AS status, label, CASE WHEN passed THEN '' ELSE info END AS info
FROM ad_test.results ORDER BY n;
SELECT count(*) FILTER (WHERE passed) AS passed, count(*) FILTER (WHERE NOT passed) AS failed FROM ad_test.results \gset
\echo Passed: :passed  Failed: :failed
ROLLBACK;
SELECT :failed = 0 AS all_tests_passed \gset
\if :all_tests_passed
    \echo ALL TESTS PASSED
\else
    \echo SOME TESTS FAILED
    DO $$ BEGIN RAISE EXCEPTION 'admission tests failed'; END $$;
\endif
