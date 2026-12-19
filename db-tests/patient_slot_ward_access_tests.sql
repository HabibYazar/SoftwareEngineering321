-- =============================================================================
-- HMS Community | acceptance tests for V17: one active appointment per patient per
-- start time (#234 decision 4; US-11, US-13) and ward occupancy access (US-22, #166)
-- Run against a database migrated to V17 (without db/seed), as the migration owner:
--     psql -X -v ON_ERROR_STOP=1 -f db-tests/patient_slot_ward_access_tests.sql
-- Scenarios run as the backend role hms_app. Each scenario is undone after it runs.
-- Everything runs in ONE transaction that is rolled back at the end (no test data kept).
-- =============================================================================
\set ON_ERROR_STOP 1
\pset pager off
\pset tuples_only on
\pset footer off
BEGIN;

CREATE SCHEMA ps_test;
CREATE TABLE ps_test.results (n serial PRIMARY KEY, story text, label text, passed boolean, info text);
CREATE TABLE ps_test.ids (k text PRIMARY KEY, v uuid);

CREATE FUNCTION ps_test.ok(p_story text, p_label text, p_pass boolean, p_info text DEFAULT '') RETURNS void
    LANGUAGE sql AS $$ INSERT INTO ps_test.results (story, label, passed, info) VALUES (p_story, p_label, coalesce(p_pass, false), p_info) $$;

-- Replaces {key} placeholders with the ids of the setup; {t10} etc. are times tomorrow (hospital time).
CREATE FUNCTION ps_test.sql(p_template text) RETURNS text
    LANGUAGE plpgsql STABLE AS $$
DECLARE
    v_sql text := p_template;
    v_day timestamptz := (date_trunc('day', now() AT TIME ZONE 'Europe/Istanbul') + interval '1 day') AT TIME ZONE 'Europe/Istanbul';
    r     record;
BEGIN
    FOR r IN SELECT k, v FROM ps_test.ids LOOP
        v_sql := replace(v_sql, '{' || r.k || '}', quote_literal(r.v) || '::uuid');
    END LOOP;
    FOR r IN SELECT * FROM (VALUES ('t1000', interval '10 hours'), ('t1015', interval '10 hours 15 minutes'),
                                   ('t1030', interval '10 hours 30 minutes'), ('t1100', interval '11 hours'),
                                   ('t1115', interval '11 hours 15 minutes')) t(k, off) LOOP
        v_sql := replace(v_sql, '{' || r.k || '}', quote_literal(v_day + r.off) || '::timestamptz');
    END LOOP;
    RETURN v_sql;
END $$;

-- Runs p_sql as hms_app (actor: account p_actor) and expects SQLSTATE p_state ('00000' = success)
-- and, optionally, the constraint name. On success, p_verify (run as the owner) must return true.
CREATE FUNCTION ps_test.check(p_story text, p_label text, p_sql text, p_state text, p_actor text DEFAULT 'rec',
                              p_constraint text DEFAULT NULL, p_verify text DEFAULT NULL) RETURNS void
    LANGUAGE plpgsql AS $$
DECLARE
    v_actor      uuid := (SELECT v FROM ps_test.ids WHERE k = p_actor);
    v_sql        text := ps_test.sql(p_sql);
    v_verify     text := ps_test.sql(p_verify);
    v_ok         boolean := true;
    v_state      text;
    v_message    text;
    v_constraint text;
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
        GET STACKED DIAGNOSTICS v_state = RETURNED_SQLSTATE, v_message = MESSAGE_TEXT, v_constraint = CONSTRAINT_NAME;
    END;
    EXECUTE 'RESET ROLE';
    IF v_state = 'TT000' THEN
        v_state := '00000';
        v_message := '';
    END IF;
    INSERT INTO ps_test.results (story, label, passed, info) VALUES (p_story, p_label,
        v_state = p_state AND coalesce(v_ok, false) AND (p_constraint IS NULL OR v_constraint = p_constraint),
        format('state=%s constraint=%s verify=%s message=%s', v_state, v_constraint, v_ok, left(v_message, 300)));
END $$;

-- ---------------------------------------------------------------------------- A. schema and permissions
SELECT ps_test.ok('US-11', 'Unique partial index on (patient_id, starts_at) for non-cancelled appointments exists',
  EXISTS (SELECT 1 FROM pg_indexes
           WHERE tablename = 'appointments' AND indexname = 'uq_appointments_patient_active_slot'
             AND indexdef LIKE 'CREATE UNIQUE INDEX%(patient_id, starts_at)%WHERE (status <> ''CANCELLED''::text)'));
-- V21 (#323): Doktor, Hekim'in izinleriyle başlar.
SELECT ps_test.ok('US-22', 'WARD_OCCUPANCY_VIEW: Administrator, Doctor, Nurse, Physician and Receptionist, no other role',
  (SELECT string_agg(r.code, ',' ORDER BY r.code) FROM role_permissions rp
     JOIN roles r ON r.id = rp.role_id JOIN permissions p ON p.id = rp.permission_id
    WHERE p.code = 'WARD_OCCUPANCY_VIEW') = 'Administrator,Doctor,Nurse,Physician,Receptionist');
SELECT ps_test.ok('US-22', 'Nurse: ward occupancy, but no patient, appointment, examination or clinical record permission',
  EXISTS (SELECT 1 FROM role_permissions rp JOIN roles r ON r.id = rp.role_id JOIN permissions p ON p.id = rp.permission_id
           WHERE r.code = 'Nurse' AND p.code = 'WARD_OCCUPANCY_VIEW')
  AND NOT EXISTS (SELECT 1 FROM role_permissions rp JOIN roles r ON r.id = rp.role_id JOIN permissions p ON p.id = rp.permission_id
                   WHERE r.code = 'Nurse' AND p.code ~ '^(PATIENT|APPOINTMENT|ENCOUNTER|CLINICAL)_'));
SELECT ps_test.ok('US-22', 'Receptionist: ward occupancy, but no examination or clinical record permission',
  EXISTS (SELECT 1 FROM role_permissions rp JOIN roles r ON r.id = rp.role_id JOIN permissions p ON p.id = rp.permission_id
           WHERE r.code = 'Receptionist' AND p.code = 'WARD_OCCUPANCY_VIEW')
  AND NOT EXISTS (SELECT 1 FROM role_permissions rp JOIN roles r ON r.id = rp.role_id JOIN permissions p ON p.id = rp.permission_id
                   WHERE r.code = 'Receptionist' AND p.code ~ '^(ENCOUNTER|CLINICAL)_'));
SELECT ps_test.ok('US-22', 'Administrator still holds every permission',
  (SELECT count(*) FROM role_permissions rp JOIN roles r ON r.id = rp.role_id WHERE r.code = 'Administrator')
  = (SELECT count(*) FROM permissions));

-- ---------------------------------------------------------------------------- setup (trusted, synthetic)
-- Two bookable physicians (doc, doc2), two patients (pat, pat2), a receptionist, a nurse and a lab technician.
--   a1: pat with doc at 10:00 tomorrow;  a2: pat with doc2 at 11:00 tomorrow.
SELECT set_config('hms.trusted_op', 'migration', true);
DO $$
DECLARE v_dep uuid; v_staff uuid; v_acc uuid; v_pat uuid; v_pat2 uuid; v_app uuid; v_day timestamptz; r record;
BEGIN
    INSERT INTO departments (name) VALUES ('Test Randevu Dahiliye') RETURNING id INTO v_dep;
    FOR r IN SELECT * FROM (VALUES ('doc', 'Physician', 'Hekim', 'a'), ('doc2', 'Physician', 'Hekimiki', 'b'),
                                   ('rec', 'Receptionist', 'Resepsiyon', 'c'), ('nurse', 'Nurse', 'Hemsire', 'd'),
                                   ('lab', 'LabTechnician', 'Laborant', 'e')) t(k, role, last, ch) LOOP
        INSERT INTO staff_members (role_id, first_name, last_name)
        SELECT id, 'Test', r.last FROM roles WHERE code = r.role RETURNING id INTO v_staff;
        INSERT INTO user_accounts (staff_member_id, username, password_hash)
        VALUES (v_staff, 'pstest.' || r.k, '$2a$10$' || repeat(r.ch, 53)) RETURNING id INTO v_acc;
        INSERT INTO ps_test.ids VALUES (r.k, v_acc), (r.k || 'staff', v_staff);
        IF r.role = 'Physician' THEN
            INSERT INTO doctor_departments (staff_member_id, department_id) VALUES (v_staff, v_dep);
            INSERT INTO physician_working_hours (staff_member_id, day_of_week, starts_at, ends_at)
            SELECT v_staff, d, TIME '08:00', TIME '17:00' FROM generate_series(1, 7) d;
        END IF;
    END LOOP;
    INSERT INTO patients (national_id, first_name, last_name, date_of_birth, gender, phone, address, condition_level)
    VALUES ('90000000032', 'Test', 'Hasta', DATE '1985-06-15', 'Female', '+90 555 000 00 32', 'Test adresi', 'MILD')
    RETURNING id INTO v_pat;
    INSERT INTO patients (national_id, first_name, last_name, date_of_birth, gender, phone, address, condition_level)
    VALUES ('90000000040', 'Diger', 'Hasta', DATE '1979-03-02', 'Male', '+90 555 000 00 40', 'Test adresi', 'MILD')
    RETURNING id INTO v_pat2;
    v_day := (date_trunc('day', now() AT TIME ZONE 'Europe/Istanbul') + interval '1 day') AT TIME ZONE 'Europe/Istanbul';
    INSERT INTO appointments (patient_id, physician_id, starts_at, ends_at)
    VALUES (v_pat, (SELECT v FROM ps_test.ids WHERE k = 'docstaff'), v_day + interval '10 hours', v_day + interval '10 hours 15 minutes')
    RETURNING id INTO v_app;
    INSERT INTO ps_test.ids VALUES ('a1', v_app);
    INSERT INTO appointments (patient_id, physician_id, starts_at, ends_at)
    VALUES (v_pat, (SELECT v FROM ps_test.ids WHERE k = 'doc2staff'), v_day + interval '11 hours', v_day + interval '11 hours 15 minutes')
    RETURNING id INTO v_app;
    INSERT INTO ps_test.ids VALUES ('a2', v_app), ('pat', v_pat), ('pat2', v_pat2);
END $$;
SELECT set_config('hms.trusted_op', '', true);

-- ---------------------------------------------------------------------------- B. #234 decision 4
SELECT ps_test.check('US-11', 'Same patient, same start time, another physician: refused (23505, patient index)',
  $q$INSERT INTO appointments (patient_id, physician_id, starts_at, ends_at) VALUES ({pat}, {doc2staff}, {t1000}, {t1015})$q$,
  '23505', 'rec', 'uq_appointments_patient_active_slot');
SELECT ps_test.check('US-11', 'Same patient, the next slot with another physician: allowed',
  $q$INSERT INTO appointments (patient_id, physician_id, starts_at, ends_at) VALUES ({pat}, {doc2staff}, {t1015}, {t1030})$q$,
  '00000');
SELECT ps_test.check('US-11', 'Another patient at the same time with another physician: allowed',
  $q$INSERT INTO appointments (patient_id, physician_id, starts_at, ends_at) VALUES ({pat2}, {doc2staff}, {t1000}, {t1015})$q$,
  '00000');
SELECT ps_test.check('US-11', 'V6 rule kept: the physician''s taken slot is refused by the slot index',
  $q$INSERT INTO appointments (patient_id, physician_id, starts_at, ends_at) VALUES ({pat2}, {docstaff}, {t1000}, {t1015})$q$,
  '23505', 'rec', 'uq_appointments_active_slot');
SELECT ps_test.check('US-12', 'After the patient''s appointment is cancelled, the same time can be booked with another physician',
  $q$UPDATE appointments SET status = 'CANCELLED' WHERE id = {a1};
     INSERT INTO appointments (patient_id, physician_id, starts_at, ends_at) VALUES ({pat}, {doc2staff}, {t1000}, {t1015})$q$,
  '00000', 'rec', NULL,
  $q$SELECT count(*) = 1 FROM appointments WHERE patient_id = {pat} AND starts_at = {t1000} AND status <> 'CANCELLED'$q$);
SELECT ps_test.check('US-13', 'Moving the patient''s other appointment onto their booked time is refused (23505, patient index)',
  $q$UPDATE appointments SET starts_at = {t1000}, ends_at = {t1015} WHERE id = {a2}$q$,
  '23505', 'rec', 'uq_appointments_patient_active_slot');
SELECT ps_test.check('US-13', 'Moving it to a free time of the patient is allowed',
  $q$UPDATE appointments SET starts_at = {t1100} + interval '1 hour', ends_at = {t1115} + interval '1 hour' WHERE id = {a2}$q$,
  '00000');
SELECT ps_test.check('US-15', 'An appointment in examination still blocks the patient''s time',
  $q$SELECT hms_set_context({doc}, NULL);
     UPDATE appointments SET status = 'IN_EXAMINATION' WHERE id = {a1};
     SELECT hms_set_context({rec}, NULL);
     INSERT INTO appointments (patient_id, physician_id, starts_at, ends_at) VALUES ({pat}, {doc2staff}, {t1000}, {t1015})$q$,
  '23505', 'rec', 'uq_appointments_patient_active_slot');

-- ---------------------------------------------------------------------------- C. US-22 access
SELECT ps_test.ok('US-22', 'Nurse, physician and receptionist accounts have WARD_OCCUPANCY_VIEW',
  has_permission((SELECT v FROM ps_test.ids WHERE k = 'nurse'), 'WARD_OCCUPANCY_VIEW')
  AND has_permission((SELECT v FROM ps_test.ids WHERE k = 'doc'), 'WARD_OCCUPANCY_VIEW')
  AND has_permission((SELECT v FROM ps_test.ids WHERE k = 'rec'), 'WARD_OCCUPANCY_VIEW'));
SELECT ps_test.ok('US-22', 'A lab technician account does not have WARD_OCCUPANCY_VIEW',
  NOT has_permission((SELECT v FROM ps_test.ids WHERE k = 'lab'), 'WARD_OCCUPANCY_VIEW'));
SELECT ps_test.check('US-22', 'The backend role can read the ward read model',
  $q$SELECT count(*) FROM hospital_beds b JOIN hospital_wards w ON w.id = b.ward_id$q$, '00000', 'nurse');

-- ---------------------------------------------------------------------------- results
\pset tuples_only off
\echo
SELECT n, story, CASE WHEN passed THEN 'PASS' ELSE 'FAIL' END AS status, label, CASE WHEN passed THEN '' ELSE info END AS info
FROM ps_test.results ORDER BY n;
SELECT count(*) FILTER (WHERE passed) AS passed, count(*) FILTER (WHERE NOT passed) AS failed FROM ps_test.results \gset
\echo Passed: :passed  Failed: :failed
ROLLBACK;
SELECT :failed = 0 AS all_tests_passed \gset
\if :all_tests_passed
    \echo ALL TESTS PASSED
\else
    \echo SOME TESTS FAILED
    DO $$ BEGIN RAISE EXCEPTION 'patient slot and ward access tests failed'; END $$;
\endif
