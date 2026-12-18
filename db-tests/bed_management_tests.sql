-- =============================================================================
-- HMS Community | acceptance tests for V19: wards, beds and bed status (US-24)
-- Run against a database migrated to V19 or later (without db/seed), as the migration owner:
--     psql -X -v ON_ERROR_STOP=1 -f db-tests/bed_management_tests.sql
-- Scenarios run as the backend role hms_app. Each scenario is undone after it runs.
-- Everything runs in ONE transaction that is rolled back at the end (no test data kept).
-- =============================================================================
\set ON_ERROR_STOP 1
\pset pager off
\pset tuples_only on
\pset footer off
BEGIN;

CREATE SCHEMA bm_test;
CREATE TABLE bm_test.results (n serial PRIMARY KEY, story text, label text, passed boolean, info text);
CREATE TABLE bm_test.ids (k text PRIMARY KEY, v uuid);

CREATE FUNCTION bm_test.ok(p_story text, p_label text, p_pass boolean, p_info text DEFAULT '') RETURNS void
    LANGUAGE sql AS $$ INSERT INTO bm_test.results (story, label, passed, info) VALUES (p_story, p_label, coalesce(p_pass, false), p_info) $$;

CREATE FUNCTION bm_test.id(p_key text) RETURNS uuid
    LANGUAGE sql STABLE AS $$ SELECT v FROM bm_test.ids WHERE k = p_key $$;

-- Replaces {key} placeholders with the ids of the setup.
CREATE FUNCTION bm_test.sql(p_template text) RETURNS text
    LANGUAGE plpgsql STABLE AS $$
DECLARE
    v_sql text := p_template;
    r     record;
BEGIN
    FOR r IN SELECT k, v FROM bm_test.ids LOOP
        v_sql := replace(v_sql, '{' || r.k || '}', quote_literal(r.v) || '::uuid');
    END LOOP;
    RETURN v_sql;
END $$;

-- Runs p_sql as hms_app (actor: account p_actor) and expects SQLSTATE p_state ('00000' = success).
-- On success, p_verify (run as the owner) must return true.
CREATE FUNCTION bm_test.check(p_story text, p_label text, p_sql text, p_state text, p_actor text DEFAULT 'adm',
                              p_verify text DEFAULT NULL) RETURNS void
    LANGUAGE plpgsql AS $$
DECLARE
    v_sql     text := bm_test.sql(p_sql);
    v_verify  text := bm_test.sql(p_verify);
    v_ok      boolean := true;
    v_state   text;
    v_message text;
BEGIN
    BEGIN
        PERFORM hms_set_context(bm_test.id(p_actor), NULL);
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
    INSERT INTO bm_test.results (story, label, passed, info) VALUES (p_story, p_label,
        v_state = p_state AND coalesce(v_ok, false),
        format('state=%s verify=%s message=%s', v_state, v_ok, left(v_message, 300)));
END $$;

CREATE FUNCTION bm_test.holders(p_permission text) RETURNS text
    LANGUAGE sql STABLE AS $$
    SELECT string_agg(r.code, ',' ORDER BY r.code)
    FROM role_permissions rp
    JOIN roles r ON r.id = rp.role_id
    JOIN permissions p ON p.id = rp.permission_id
    WHERE p.code = p_permission AND r.code <> 'Doctor' $$;

-- ---------------------------------------------------------------------------- A. schema and permissions
SELECT bm_test.ok('US-24', 'WARD_MANAGE (add and edit wards and beds): Administrator only',
  bm_test.holders('WARD_MANAGE') = 'Administrator');
SELECT bm_test.ok('US-24', 'BED_STATUS_MANAGE: Administrator and Nurse',
  bm_test.holders('BED_STATUS_MANAGE') = 'Administrator,Nurse');
SELECT bm_test.ok('US-24', 'BED_CLEANING_COMPLETE: Administrator and Cleaning Staff',
  bm_test.holders('BED_CLEANING_COMPLETE') = 'Administrator,CleaningStaff');
SELECT bm_test.ok('US-24', 'ADMISSION_MANAGE now also held by the Nurse',
  bm_test.holders('ADMISSION_MANAGE') = 'Administrator,Nurse,Physician');
SELECT bm_test.ok('US-03', 'Error code HB010 (409) and audit entity types HOSPITAL_WARD, HOSPITAL_BED exist',
  EXISTS (SELECT 1 FROM hms_error_codes WHERE sqlstate = 'HB010' AND name = 'BED_STATUS_CONFLICT' AND http_status = 409)
  AND (SELECT count(*) FROM audit_entity_types WHERE code IN ('HOSPITAL_WARD', 'HOSPITAL_BED')) = 2);
SELECT bm_test.ok('NFR', 'Backend role may read and write wards and beds (rules are enforced by triggers)',
  has_table_privilege('hms_app', 'hospital_wards', 'SELECT,INSERT,UPDATE,DELETE')
  AND has_table_privilege('hms_app', 'hospital_beds', 'SELECT,INSERT,UPDATE,DELETE'));
SELECT bm_test.ok('US-22', 'occupied always equals status = OCCUPIED (check constraint)',
  EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ck_hospital_beds_occupied')
  AND EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ck_hospital_beds_status'));

-- ---------------------------------------------------------------------------- setup (trusted, synthetic)
-- Ward w1 (in use): b1 available, b2 cleaning, b3 marked occupied without an admission (old data),
-- b4 occupied by patient pat (admission ad1), b5 out of service. Ward w2 (in use): no beds.
SELECT set_config('hms.trusted_op', 'migration', true);
DO $$
DECLARE v_staff uuid; v_acc uuid; v_id uuid; r record;
BEGIN
    FOR r IN SELECT * FROM (VALUES ('adm', 'Administrator', 'Yonetici', 'a'), ('nurse', 'Nurse', 'Hemsire', 'b'),
                                   ('clean', 'CleaningStaff', 'Temizlik', 'c'), ('doc', 'Physician', 'Hekim', 'd'),
                                   ('rec', 'Receptionist', 'Resepsiyon', 'e')) t(k, role, last, ch) LOOP
        INSERT INTO staff_members (role_id, first_name, last_name)
        SELECT id, 'Test', r.last FROM roles WHERE code = r.role RETURNING id INTO v_staff;
        INSERT INTO user_accounts (staff_member_id, username, password_hash)
        VALUES (v_staff, 'bmtest.' || r.k, '$2a$10$' || repeat(r.ch, 53)) RETURNING id INTO v_acc;
        INSERT INTO bm_test.ids VALUES (r.k, v_acc), (r.k || 'staff', v_staff);
    END LOOP;

    INSERT INTO hospital_wards (name) VALUES ('Test Yatak Servisi') RETURNING id INTO v_id;
    INSERT INTO bm_test.ids VALUES ('w1', v_id);
    INSERT INTO hospital_wards (name) VALUES ('Test Bos Servis') RETURNING id INTO v_id;
    INSERT INTO bm_test.ids VALUES ('w2', v_id);
    INSERT INTO hospital_beds (ward_id, label) VALUES (bm_test.id('w1'), 'Y-01') RETURNING id INTO v_id;
    INSERT INTO bm_test.ids VALUES ('b1', v_id);
    INSERT INTO hospital_beds (ward_id, label, status) VALUES (bm_test.id('w1'), 'Y-02', 'CLEANING') RETURNING id INTO v_id;
    INSERT INTO bm_test.ids VALUES ('b2', v_id);
    INSERT INTO hospital_beds (ward_id, label, occupied) VALUES (bm_test.id('w1'), 'Y-03', true) RETURNING id INTO v_id;
    INSERT INTO bm_test.ids VALUES ('b3', v_id);
    INSERT INTO hospital_beds (ward_id, label) VALUES (bm_test.id('w1'), 'Y-04') RETURNING id INTO v_id;
    INSERT INTO bm_test.ids VALUES ('b4', v_id);
    INSERT INTO hospital_beds (ward_id, label, status, status_reason)
    VALUES (bm_test.id('w1'), 'Y-05', 'OUT_OF_SERVICE', 'Test: yatak arizasi') RETURNING id INTO v_id;
    INSERT INTO bm_test.ids VALUES ('b5', v_id);

    FOR r IN SELECT * FROM (VALUES ('pat', '90000000091', 'Bir'), ('pat2', '90000000105', 'Iki')) t(k, nid, last) LOOP
        INSERT INTO patients (national_id, first_name, last_name, date_of_birth, gender, phone, address, condition_level)
        VALUES (r.nid, 'Yatak', r.last, DATE '1975-09-30', 'Male', '+90 555 000 02 00', 'Test adresi', 'MILD')
        RETURNING id INTO v_id;
        INSERT INTO bm_test.ids VALUES (r.k, v_id);
    END LOOP;
    INSERT INTO admissions (patient_id, bed_id, admitted_by)
    VALUES (bm_test.id('pat'), bm_test.id('b4'), bm_test.id('docstaff')) RETURNING id INTO v_id;
    INSERT INTO bm_test.ids VALUES ('ad1', v_id);
END $$;
SELECT set_config('hms.trusted_op', '', true);

SELECT bm_test.ok('US-24', 'Setup: statuses are AVAILABLE, CLEANING, OCCUPIED (old data), OCCUPIED (admission), OUT_OF_SERVICE',
  (SELECT string_agg(status || ':' || occupied, ',' ORDER BY label) FROM hospital_beds WHERE ward_id = bm_test.id('w1'))
  = 'AVAILABLE:false,CLEANING:false,OCCUPIED:true,OCCUPIED:true,OUT_OF_SERVICE:false');

-- ---------------------------------------------------------------------------- B. wards and beds (Administrator)
SELECT bm_test.check('US-24', 'The Administrator adds a ward; it is audited (RECORD_CREATE, HOSPITAL_WARD)',
  $q$INSERT INTO hospital_wards (name) VALUES ('Yeni Test Servisi')$q$, '00000', 'adm',
  $q$SELECT EXISTS (SELECT 1 FROM audit_log l
                      JOIN audit_actions a ON a.id = l.action_id
                      JOIN audit_entity_types t ON t.id = l.entity_type_id
                      JOIN hospital_wards w ON w.id = l.entity_id
                     WHERE a.code = 'RECORD_CREATE' AND t.code = 'HOSPITAL_WARD' AND w.name = 'Yeni Test Servisi'
                       AND l.actor_user_id = {adm})$q$);
SELECT bm_test.check('US-24', 'A nurse cannot add a ward (HA403)',
  $q$INSERT INTO hospital_wards (name) VALUES ('Hemsire Servisi')$q$, 'HA403', 'nurse');
SELECT bm_test.check('US-24', 'Ward names are unique, case-insensitive (HV001)',
  $q$INSERT INTO hospital_wards (name) VALUES ('TEST YATAK SERVISI')$q$, 'HV001', 'adm');
SELECT bm_test.check('US-24', 'A blank ward name is a field error (HV001)',
  $q$INSERT INTO hospital_wards (name) VALUES ('  ')$q$, 'HV001', 'adm');
SELECT bm_test.check('US-24', 'The Administrator adds an available bed; time and staff of the status are recorded',
  $q$INSERT INTO hospital_beds (ward_id, label) VALUES ({w2}, 'B-01')$q$, '00000', 'adm',
  $q$SELECT status = 'AVAILABLE' AND NOT occupied AND status_changed_by = {admstaff}
            AND status_changed_at > now() - interval '1 minute'
       FROM hospital_beds WHERE ward_id = {w2} AND label = 'B-01'$q$);
SELECT bm_test.check('US-24', 'A new bed may start out of service with a reason',
  $q$INSERT INTO hospital_beds (ward_id, label, status, status_reason) VALUES ({w2}, 'B-02', 'OUT_OF_SERVICE', 'Montaj bekliyor')$q$,
  '00000', 'adm',
  $q$SELECT status_reason = 'Montaj bekliyor' FROM hospital_beds WHERE ward_id = {w2} AND label = 'B-02'$q$);
SELECT bm_test.check('US-24', 'Out of service without a reason is a field error (HV001)',
  $q$INSERT INTO hospital_beds (ward_id, label, status) VALUES ({w2}, 'B-03', 'OUT_OF_SERVICE')$q$, 'HV001', 'adm');
SELECT bm_test.check('US-24', 'A new bed cannot start occupied (HB010)',
  $q$INSERT INTO hospital_beds (ward_id, label, status) VALUES ({w2}, 'B-04', 'OCCUPIED')$q$, 'HB010', 'adm');
SELECT bm_test.check('US-24', 'A new bed cannot be flagged occupied (HB010)',
  $q$INSERT INTO hospital_beds (ward_id, label, occupied) VALUES ({w2}, 'B-05', true)$q$, 'HB010', 'adm');
SELECT bm_test.check('US-24', 'An unknown status is a field error (HV001)',
  $q$INSERT INTO hospital_beds (ward_id, label, status) VALUES ({w2}, 'B-06', 'BROKEN')$q$, 'HV001', 'adm');
SELECT bm_test.check('US-24', 'A nurse cannot add a bed (HA403)',
  $q$INSERT INTO hospital_beds (ward_id, label) VALUES ({w2}, 'B-07')$q$, 'HA403', 'nurse');
SELECT bm_test.check('US-24', 'Bed labels are unique within a ward (23505)',
  $q$INSERT INTO hospital_beds (ward_id, label) VALUES ({w1}, 'Y-01')$q$, '23505', 'adm');
SELECT bm_test.check('US-24', 'The Administrator renames a bed',
  $q$UPDATE hospital_beds SET label = 'Y-01A' WHERE id = {b1}$q$, '00000', 'adm',
  $q$SELECT label = 'Y-01A' FROM hospital_beds WHERE id = {b1}$q$);
SELECT bm_test.check('US-24', 'A nurse cannot rename a bed (HA403)',
  $q$UPDATE hospital_beds SET label = 'Y-01B' WHERE id = {b1}$q$, 'HA403', 'nurse');
SELECT bm_test.check('US-24', 'The Administrator moves an empty bed to another ward',
  $q$UPDATE hospital_beds SET ward_id = {w2} WHERE id = {b1}$q$, '00000', 'adm',
  $q$SELECT ward_id = {w2} FROM hospital_beds WHERE id = {b1}$q$);
SELECT bm_test.check('US-24', 'A bed with a patient cannot move to another ward (HB010)',
  $q$UPDATE hospital_beds SET ward_id = {w2} WHERE id = {b4}$q$, 'HB010', 'adm');
SELECT bm_test.check('US-24', 'The Administrator removes an empty bed; it is audited (RECORD_DELETE, HOSPITAL_BED)',
  $q$DELETE FROM hospital_beds WHERE id = {b1}$q$, '00000', 'adm',
  $q$SELECT NOT EXISTS (SELECT 1 FROM hospital_beds WHERE id = {b1})
            AND EXISTS (SELECT 1 FROM audit_log l JOIN audit_actions a ON a.id = l.action_id
                         WHERE a.code = 'RECORD_DELETE' AND l.entity_id = {b1})$q$);
SELECT bm_test.check('US-24', 'A bed with a patient cannot be removed (HB010)',
  $q$DELETE FROM hospital_beds WHERE id = {b4}$q$, 'HB010', 'adm');
SELECT bm_test.check('US-24', 'A nurse cannot remove a bed (HA403)',
  $q$DELETE FROM hospital_beds WHERE id = {b1}$q$, 'HA403', 'nurse');
SELECT bm_test.check('US-24', 'A ward with an admitted patient cannot be closed (HB010)',
  $q$UPDATE hospital_wards SET is_active = false WHERE id = {w1}$q$, 'HB010', 'adm');
SELECT bm_test.check('US-24', 'A ward without patients can be closed; admissions to it are then refused (HB008)',
  $q$UPDATE hospital_beds SET ward_id = {w2} WHERE id = {b1};
     UPDATE hospital_wards SET is_active = false WHERE id = {w2};
     INSERT INTO admissions (patient_id, bed_id) VALUES ({pat2}, {b1})$q$, 'HB008', 'adm');

-- ---------------------------------------------------------------------------- C. bed status
SELECT bm_test.check('US-24', 'A nurse takes an available bed out of service with a reason',
  $q$UPDATE hospital_beds SET status = 'OUT_OF_SERVICE', status_reason = 'Yatak motoru arizali' WHERE id = {b1}$q$,
  '00000', 'nurse',
  $q$SELECT status = 'OUT_OF_SERVICE' AND status_reason = 'Yatak motoru arizali' AND status_changed_by = {nursestaff}
       FROM hospital_beds WHERE id = {b1}$q$);
SELECT bm_test.check('US-24', 'Out of service needs a reason (HV001)',
  $q$UPDATE hospital_beds SET status = 'OUT_OF_SERVICE' WHERE id = {b1}$q$, 'HV001', 'nurse');
SELECT bm_test.check('US-24', 'A blank reason is not a reason (HV001)',
  $q$UPDATE hospital_beds SET status = 'OUT_OF_SERVICE', status_reason = '   ' WHERE id = {b1}$q$, 'HV001', 'nurse');
SELECT bm_test.check('US-24', 'Back in service: the old reason is cleared (it stays in the audit log)',
  $q$UPDATE hospital_beds SET status = 'AVAILABLE' WHERE id = {b5}$q$, '00000', 'nurse',
  $q$SELECT status = 'AVAILABLE' AND status_reason IS NULL FROM hospital_beds WHERE id = {b5}$q$);
SELECT bm_test.check('US-24', 'Cleaning staff mark a cleaned bed available',
  $q$UPDATE hospital_beds SET status = 'AVAILABLE' WHERE id = {b2}$q$, '00000', 'clean',
  $q$SELECT status = 'AVAILABLE' AND status_changed_by = {cleanstaff} FROM hospital_beds WHERE id = {b2}$q$);
SELECT bm_test.check('US-24', 'Cleaning staff cannot take a bed out of service (HA403)',
  $q$UPDATE hospital_beds SET status = 'OUT_OF_SERVICE', status_reason = 'Temizlik' WHERE id = {b2}$q$, 'HA403', 'clean');
SELECT bm_test.check('US-24', 'Cleaning staff cannot send an available bed to cleaning (HA403)',
  $q$UPDATE hospital_beds SET status = 'CLEANING' WHERE id = {b1}$q$, 'HA403', 'clean');
SELECT bm_test.check('US-24', 'A nurse can also mark a cleaned bed available',
  $q$UPDATE hospital_beds SET status = 'AVAILABLE' WHERE id = {b2}$q$, '00000', 'nurse');
SELECT bm_test.check('US-24', 'A receptionist cannot change a bed status (HA403)',
  $q$UPDATE hospital_beds SET status = 'AVAILABLE' WHERE id = {b2}$q$, 'HA403', 'rec');
SELECT bm_test.check('US-24', 'A physician cannot change a bed status (HA403)',
  $q$UPDATE hospital_beds SET status = 'AVAILABLE' WHERE id = {b2}$q$, 'HA403', 'doc');
SELECT bm_test.check('US-24', 'Only the nurse or Administrator may edit the reason (HA403 for cleaning staff)',
  $q$UPDATE hospital_beds SET status_reason = 'Baska gerekce' WHERE id = {b5}$q$, 'HA403', 'clean');
SELECT bm_test.check('US-24', 'Nobody sets a bed occupied by hand, not even the Administrator (HB010)',
  $q$UPDATE hospital_beds SET status = 'OCCUPIED' WHERE id = {b1}$q$, 'HB010', 'adm');
SELECT bm_test.check('US-24', 'A bed with an admitted patient is freed only by discharge (HB010)',
  $q$UPDATE hospital_beds SET status = 'AVAILABLE' WHERE id = {b4}$q$, 'HB010', 'adm');
SELECT bm_test.check('US-24', 'A bed shown occupied without an admission (old data) can be corrected by a nurse',
  $q$UPDATE hospital_beds SET status = 'AVAILABLE' WHERE id = {b3}$q$, '00000', 'nurse',
  $q$SELECT status = 'AVAILABLE' AND NOT occupied FROM hospital_beds WHERE id = {b3}$q$);
SELECT bm_test.check('US-24', 'Admission to a bed waiting for cleaning is refused (HB008)',
  $q$INSERT INTO admissions (patient_id, bed_id) VALUES ({pat2}, {b2})$q$, 'HB008', 'nurse');
SELECT bm_test.check('US-24', 'Admission to an out-of-service bed is refused (HB008)',
  $q$INSERT INTO admissions (patient_id, bed_id) VALUES ({pat2}, {b5})$q$, 'HB008', 'nurse');
SELECT bm_test.check('US-24', 'Full cycle: nurse admits, nurse discharges, cleaning staff frees the bed',
  $q$INSERT INTO admissions (patient_id, bed_id) VALUES ({pat2}, {b1});
     SELECT hms_set_context({nurse}, NULL);
     UPDATE admissions SET discharged_at = now() WHERE patient_id = {pat2};
     SELECT hms_set_context({clean}, NULL);
     UPDATE hospital_beds SET status = 'AVAILABLE' WHERE id = {b1}$q$, '00000', 'nurse',
  $q$SELECT (SELECT status = 'AVAILABLE' FROM hospital_beds WHERE id = {b1})
            AND (SELECT discharged_by = {nursestaff} FROM admissions WHERE patient_id = {pat2})$q$);

-- ---------------------------------------------------------------------------- D. audit and old data
SELECT bm_test.check('US-03', 'A status change is audited with before/after status and the reason',
  $q$UPDATE hospital_beds SET status = 'OUT_OF_SERVICE', status_reason = 'Bakim' WHERE id = {b1}$q$, '00000', 'nurse',
  $q$SELECT l.details -> 'changes' -> 'status' = '["AVAILABLE", "OUT_OF_SERVICE"]'::jsonb
            AND l.details -> 'changes' -> 'status_reason' = '[null, "Bakim"]'::jsonb
            AND l.actor_user_id = {nurse}
       FROM audit_log l JOIN audit_actions a ON a.id = l.action_id JOIN audit_entity_types t ON t.id = l.entity_type_id
      WHERE a.code = 'RECORD_UPDATE' AND t.code = 'HOSPITAL_BED' AND l.entity_id = {b1}
      ORDER BY l.id DESC LIMIT 1$q$);
SELECT bm_test.check('US-03', 'Discharge moves the bed to cleaning and that change is audited too',
  $q$UPDATE admissions SET discharged_at = now() WHERE id = {ad1}$q$, '00000', 'nurse',
  $q$SELECT l.details -> 'changes' -> 'status' = '["OCCUPIED", "CLEANING"]'::jsonb
       FROM audit_log l JOIN audit_actions a ON a.id = l.action_id
      WHERE a.code = 'RECORD_UPDATE' AND l.entity_id = {b4}
      ORDER BY l.id DESC LIMIT 1$q$);
SELECT bm_test.check('US-22', 'Demo seed and V15-era rows that only send occupied = true still load as OCCUPIED',
  $q$SELECT set_config('hms.trusted_op', 'migration', true);
     INSERT INTO hospital_beds (ward_id, label, occupied) VALUES ({w2}, 'D-01', true);
     SELECT set_config('hms.trusted_op', '', true)$q$, '00000', 'adm',
  $q$SELECT status = 'OCCUPIED' AND occupied FROM hospital_beds WHERE ward_id = {w2} AND label = 'D-01'$q$);

-- ---------------------------------------------------------------------------- results
\pset tuples_only off
\echo
SELECT n, story, CASE WHEN passed THEN 'PASS' ELSE 'FAIL' END AS status, label, CASE WHEN passed THEN '' ELSE info END AS info
FROM bm_test.results ORDER BY n;
SELECT count(*) FILTER (WHERE passed) AS passed, count(*) FILTER (WHERE NOT passed) AS failed FROM bm_test.results \gset
\echo Passed: :passed  Failed: :failed
ROLLBACK;
SELECT :failed = 0 AS all_tests_passed \gset
\if :all_tests_passed
    \echo ALL TESTS PASSED
\else
    \echo SOME TESTS FAILED
    DO $$ BEGIN RAISE EXCEPTION 'bed management tests failed'; END $$;
\endif
