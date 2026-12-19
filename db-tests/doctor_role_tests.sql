-- =============================================================================
-- HMS Community | acceptance tests for V21: separate Doctor role (US-02, US-05)
-- Run against a database migrated to V21 or later (without db/seed), as the migration owner:
--     psql -X -v ON_ERROR_STOP=1 -f db-tests/doctor_role_tests.sql
-- Scenarios run as the backend role hms_app. Each scenario is undone after it runs.
-- Everything runs in ONE transaction that is rolled back at the end (no test data kept).
-- =============================================================================
\set ON_ERROR_STOP 1
\pset pager off
\pset tuples_only on
\pset footer off
BEGIN;

CREATE SCHEMA dr_test;
CREATE TABLE dr_test.results (n serial PRIMARY KEY, story text, label text, passed boolean, info text);
CREATE TABLE dr_test.ids (k text PRIMARY KEY, v uuid);
CREATE TABLE dr_test.ts (k text PRIMARY KEY, v timestamptz);

CREATE FUNCTION dr_test.ok(p_story text, p_label text, p_pass boolean, p_info text DEFAULT '') RETURNS void
    LANGUAGE sql AS $$ INSERT INTO dr_test.results (story, label, passed, info) VALUES (p_story, p_label, coalesce(p_pass, false), p_info) $$;

CREATE FUNCTION dr_test.id(p_key text) RETURNS uuid
    LANGUAGE sql STABLE AS $$ SELECT v FROM dr_test.ids WHERE k = p_key $$;

-- Replaces {key} placeholders with the ids and times of the setup.
CREATE FUNCTION dr_test.sql(p_template text) RETURNS text
    LANGUAGE plpgsql STABLE AS $$
DECLARE
    v_sql text := p_template;
    r     record;
BEGIN
    FOR r IN SELECT k, v FROM dr_test.ids LOOP
        v_sql := replace(v_sql, '{' || r.k || '}', quote_literal(r.v) || '::uuid');
    END LOOP;
    FOR r IN SELECT k, v FROM dr_test.ts LOOP
        v_sql := replace(v_sql, '{' || r.k || '}', quote_literal(r.v::text) || '::timestamptz');
    END LOOP;
    RETURN v_sql;
END $$;

-- Runs p_sql as hms_app (actor: account p_actor) and expects SQLSTATE p_state ('00000' = success).
-- On success, p_verify (run as the owner) must return true.
CREATE FUNCTION dr_test.check(p_story text, p_label text, p_sql text, p_state text, p_actor text DEFAULT 'adm',
                              p_verify text DEFAULT NULL) RETURNS void
    LANGUAGE plpgsql AS $$
DECLARE
    v_sql     text := dr_test.sql(p_sql);
    v_verify  text := dr_test.sql(p_verify);
    v_ok      boolean := true;
    v_state   text;
    v_message text;
BEGIN
    BEGIN
        PERFORM hms_set_context(dr_test.id(p_actor), NULL);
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
    INSERT INTO dr_test.results (story, label, passed, info) VALUES (p_story, p_label,
        v_state = p_state AND coalesce(v_ok, false),
        format('state=%s verify=%s message=%s', v_state, v_ok, left(v_message, 300)));
END $$;

CREATE FUNCTION dr_test.perms(p_role text) RETURNS text
    LANGUAGE sql STABLE AS $$
    SELECT coalesce(string_agg(p.code, ',' ORDER BY p.code), '')
    FROM role_permissions rp JOIN roles r ON r.id = rp.role_id JOIN permissions p ON p.id = rp.permission_id
    WHERE r.code = p_role $$;

-- ---------------------------------------------------------------------------- A. schema and permissions
-- The backend lists roles in sort order and expects Doctor last, as in StaffRole (#329).
SELECT dr_test.ok('US-02', 'Doctor is role 8 (Doktor / Doctor) and comes last in the role order',
  EXISTS (SELECT 1 FROM roles WHERE id = 8 AND code = 'Doctor' AND name_tr = 'Doktor' AND name_en = 'Doctor'
                                AND sort_order > ALL (SELECT sort_order FROM roles WHERE code <> 'Doctor')));
SELECT dr_test.ok('US-02', 'Only Physician and Doctor are in the physician category (roles.is_physician)',
  (SELECT string_agg(code, ',' ORDER BY code) FROM roles WHERE is_physician) = 'Doctor,Physician');
SELECT dr_test.ok('US-02', 'Doctor starts with exactly the permissions of Physician',
  dr_test.perms('Doctor') = dr_test.perms('Physician') AND dr_test.perms('Doctor') <> '');
SELECT dr_test.ok('US-05', 'HS004 names both physician roles',
  (SELECT message_en FROM hms_error_codes WHERE sqlstate = 'HS004') LIKE '%Physician or Doctor%');

-- ---------------------------------------------------------------------------- setup (trusted, synthetic)
-- docr: Doctor in an active department, works Mondays 09:00-12:00. docr2: Doctor without a department.
-- phys: Physician in the department. Ward with one available bed.
SELECT set_config('hms.trusted_op', 'migration', true);
DO $$
DECLARE v_staff uuid; v_acc uuid; v_id uuid; v_dep uuid; v_base timestamptz; r record;
BEGIN
    INSERT INTO departments (name) VALUES ('Test Doktor Bolumu') RETURNING id INTO v_dep;
    INSERT INTO dr_test.ids VALUES ('dep', v_dep);
    FOR r IN SELECT * FROM (VALUES ('adm', 'Administrator', 'Yonetici', 'a', false), ('docr', 'Doctor', 'Doktor', 'b', true),
                                   ('docr2', 'Doctor', 'Doktoriki', 'c', false), ('phys', 'Physician', 'Hekim', 'd', true),
                                   ('nurse', 'Nurse', 'Hemsire', 'e', false), ('rec', 'Receptionist', 'Resepsiyon', 'f', false))
                           t(k, role, last, ch, dept) LOOP
        INSERT INTO staff_members (role_id, first_name, last_name)
        SELECT id, 'Test', r.last FROM roles WHERE code = r.role RETURNING id INTO v_staff;
        INSERT INTO user_accounts (staff_member_id, username, password_hash)
        VALUES (v_staff, 'drtest.' || r.k, '$2a$10$' || repeat(r.ch, 53)) RETURNING id INTO v_acc;
        INSERT INTO dr_test.ids VALUES (r.k, v_acc), (r.k || 'staff', v_staff);
        IF r.dept THEN
            INSERT INTO doctor_departments (staff_member_id, department_id) VALUES (v_staff, v_dep);
        END IF;
    END LOOP;
    INSERT INTO physician_working_hours (staff_member_id, day_of_week, starts_at, ends_at)
    VALUES (dr_test.id('docrstaff'), 1, '09:00', '12:00');

    INSERT INTO patients (national_id, first_name, last_name, date_of_birth, gender, phone, address, condition_level)
    VALUES ('90000000121', 'Doktor', 'Hasta', DATE '1988-11-05', 'Male', '+90 555 000 04 00', 'Test adresi', 'MILD')
    RETURNING id INTO v_id;
    INSERT INTO dr_test.ids VALUES ('pat', v_id);

    INSERT INTO hospital_wards (name) VALUES ('Test Doktor Servisi') RETURNING id INTO v_id;
    INSERT INTO hospital_beds (ward_id, label) VALUES (v_id, 'DR-01') RETURNING id INTO v_id;
    INSERT INTO dr_test.ids VALUES ('bed', v_id);

    v_base := (date_trunc('week', now() AT TIME ZONE 'Europe/Istanbul') + interval '7 days') AT TIME ZONE 'Europe/Istanbul';
    INSERT INTO dr_test.ts VALUES ('mon09', v_base + interval '9 hours'), ('mon20', v_base + interval '20 hours'),
                                  ('tue08', v_base + interval '1 day 8 hours');

    INSERT INTO appointments (patient_id, physician_id, starts_at, ends_at)
    VALUES (dr_test.id('pat'), dr_test.id('docrstaff'), v_base + interval '9 hours 30 minutes', v_base + interval '9 hours 45 minutes')
    RETURNING id INTO v_id;
    INSERT INTO dr_test.ids VALUES ('appt', v_id);
END $$;
SELECT set_config('hms.trusted_op', '', true);

-- ---------------------------------------------------------------------------- B. same rights as Physician
SELECT dr_test.ok('US-09', 'A Doctor with a department is listed in the doctor directory (doctors view)',
  EXISTS (SELECT 1 FROM doctors WHERE id = dr_test.id('docrstaff') AND department_id = dr_test.id('dep')));
SELECT dr_test.ok('US-02', 'A Doctor account holds the physician permissions (examination, records, lab, admission)',
  has_permission(dr_test.id('docr'), 'ENCOUNTER_MANAGE') AND has_permission(dr_test.id('docr'), 'CLINICAL_RECORD_VIEW')
  AND has_permission(dr_test.id('docr'), 'CLINICAL_NOTE_EDIT') AND has_permission(dr_test.id('docr'), 'LAB_REQUEST_CREATE')
  AND has_permission(dr_test.id('docr'), 'ADMISSION_MANAGE') AND has_permission(dr_test.id('docr'), 'APPOINTMENT_VIEW_OWN')
  AND NOT has_permission(dr_test.id('docr'), 'STAFF_ACCOUNT_MANAGE'));
SELECT dr_test.check('US-05', 'The Administrator assigns a Doctor to a department',
  $q$INSERT INTO doctor_departments (staff_member_id, department_id) VALUES ({docr2staff}, {dep})$q$, '00000', 'adm');
SELECT dr_test.check('US-05', 'A nurse still cannot be assigned to a department (HS004)',
  $q$INSERT INTO doctor_departments (staff_member_id, department_id) VALUES ({nursestaff}, {dep})$q$, 'HS004', 'adm');
SELECT dr_test.check('US-11', 'A receptionist books an appointment with a Doctor',
  $q$INSERT INTO appointments (patient_id, physician_id, starts_at, ends_at) VALUES ({pat}, {docrstaff}, {mon09}, {mon09} + interval '15 minutes')$q$,
  '00000', 'rec');
SELECT dr_test.check('US-11', 'A Doctor without a department cannot be booked (HB002), like a Physician',
  $q$INSERT INTO appointments (patient_id, physician_id, starts_at, ends_at) VALUES ({pat}, {docr2staff}, {mon09}, {mon09} + interval '15 minutes')$q$,
  'HB002', 'rec');
SELECT dr_test.check('US-15', 'The Doctor starts the examination of their own appointment',
  $q$UPDATE appointments SET status = 'IN_EXAMINATION' WHERE id = {appt};
     INSERT INTO encounters (appointment_id, patient_id, physician_id) VALUES ({appt}, {pat}, {docrstaff})$q$, '00000', 'docr',
  $q$SELECT status = 'IN_EXAMINATION' FROM appointments WHERE id = {appt}$q$);
SELECT dr_test.check('US-15', 'A Physician cannot start a Doctor''s appointment (HC002)',
  $q$UPDATE appointments SET status = 'IN_EXAMINATION' WHERE id = {appt}$q$, 'HC002', 'phys');
SELECT dr_test.check('US-23', 'A Doctor admits a patient',
  $q$INSERT INTO admissions (patient_id, bed_id) VALUES ({pat}, {bed})$q$, '00000', 'docr',
  $q$SELECT admitted_by = {docrstaff} FROM admissions WHERE patient_id = {pat}$q$);
SELECT dr_test.check('US-25', 'A Doctor can be given a shift (physician category)',
  $q$INSERT INTO physician_shifts (staff_member_id, shift_type, starts_at, ends_at) VALUES ({docrstaff}, 'NIGHT', {mon20}, {tue08})$q$,
  '00000', 'adm');

-- ---------------------------------------------------------------------------- C. role changes and separate management
SELECT dr_test.check('US-05', 'Physician -> Doctor keeps the department',
  $q$UPDATE staff_members SET role_id = (SELECT id FROM roles WHERE code = 'Doctor') WHERE id = {physstaff}$q$, '00000', 'adm',
  $q$SELECT EXISTS (SELECT 1 FROM doctor_departments WHERE staff_member_id = {physstaff})$q$);
SELECT dr_test.check('US-05', 'Doctor -> Nurse leaves the department',
  $q$UPDATE staff_members SET role_id = (SELECT id FROM roles WHERE code = 'Nurse') WHERE id = {docrstaff}$q$, '00000', 'adm',
  $q$SELECT NOT EXISTS (SELECT 1 FROM doctor_departments WHERE staff_member_id = {docrstaff})$q$);
SELECT dr_test.check('US-05', 'Doctor and Physician permissions are managed separately',
  $q$DELETE FROM role_permissions
      WHERE role_id = (SELECT id FROM roles WHERE code = 'Doctor')
        AND permission_id = (SELECT id FROM permissions WHERE code = 'LAB_REQUEST_CREATE')$q$, '00000', 'adm',
  $q$SELECT NOT has_permission({docr}, 'LAB_REQUEST_CREATE') AND has_permission({phys}, 'LAB_REQUEST_CREATE')$q$);
SELECT dr_test.check('US-05', 'A receptionist cannot change the Doctor role''s permissions (HA403)',
  $q$DELETE FROM role_permissions WHERE role_id = (SELECT id FROM roles WHERE code = 'Doctor')$q$, 'HA403', 'rec');

-- ---------------------------------------------------------------------------- results
\pset tuples_only off
\echo
SELECT n, story, CASE WHEN passed THEN 'PASS' ELSE 'FAIL' END AS status, label, CASE WHEN passed THEN '' ELSE info END AS info
FROM dr_test.results ORDER BY n;
SELECT count(*) FILTER (WHERE passed) AS passed, count(*) FILTER (WHERE NOT passed) AS failed FROM dr_test.results \gset
\echo Passed: :passed  Failed: :failed
ROLLBACK;
SELECT :failed = 0 AS all_tests_passed \gset
\if :all_tests_passed
    \echo ALL TESTS PASSED
\else
    \echo SOME TESTS FAILED
    DO $$ BEGIN RAISE EXCEPTION 'doctor role tests failed'; END $$;
\endif
