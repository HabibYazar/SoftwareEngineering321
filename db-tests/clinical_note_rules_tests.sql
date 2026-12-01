-- =============================================================================
-- HMS Community | acceptance tests for V10 (approved ICD-10 subset) and
-- V11 (only active ICD-10 codes in examination notes), US-17.1 / #117
-- Run against a database migrated to V11 (without db/seed), as the migration owner:
--     psql -X -v ON_ERROR_STOP=1 -f db-tests/clinical_note_rules_tests.sql
-- Writes are made by the backend role hms_app acting as the assigned physician.
-- Everything runs in ONE transaction that is rolled back at the end.
-- =============================================================================
\set ON_ERROR_STOP 1
\pset pager off
\pset tuples_only on
\pset footer off
BEGIN;

CREATE SCHEMA cn_test;
GRANT USAGE ON SCHEMA cn_test TO hms_app;
CREATE TABLE cn_test.results (n serial PRIMARY KEY, label text, passed boolean, info text);
CREATE TABLE cn_test.ids (k text PRIMARY KEY, v uuid);

-- Runs p_sql as hms_app with the physician as actor; checks SQLSTATE, COLUMN and a LIKE pattern on DETAIL.
CREATE FUNCTION cn_test.check(p_label text, p_sql text, p_state text,
                              p_column text DEFAULT NULL, p_detail_like text DEFAULT NULL) RETURNS void
    LANGUAGE plpgsql AS $$
DECLARE
    v_actor  uuid := (SELECT v FROM cn_test.ids WHERE k = 'doc');
    v_state  text := '00000';
    v_column text;
    v_detail text;
BEGIN
    BEGIN
        PERFORM hms_set_context(v_actor, NULL);
        EXECUTE 'SET LOCAL ROLE hms_app';
        EXECUTE p_sql;
        EXECUTE 'RESET ROLE';
    EXCEPTION WHEN OTHERS THEN
        GET STACKED DIAGNOSTICS v_state = RETURNED_SQLSTATE, v_column = COLUMN_NAME, v_detail = PG_EXCEPTION_DETAIL;
        EXECUTE 'RESET ROLE';
    END;
    INSERT INTO cn_test.results (label, passed, info) VALUES (p_label,
        v_state = p_state AND (p_column IS NULL OR v_column = p_column) AND (p_detail_like IS NULL OR v_detail LIKE p_detail_like),
        format('state=%s column=%s detail=%s', v_state, v_column, left(v_detail, 300)));
END $$;

CREATE FUNCTION cn_test.ok(p_label text, p_pass boolean, p_info text DEFAULT '') RETURNS void
    LANGUAGE sql AS $$ INSERT INTO cn_test.results (label, passed, info) VALUES (p_label, coalesce(p_pass, false), p_info) $$;

-- ---------------------------------------------------------------------------- setup (trusted, synthetic)
SELECT set_config('hms.trusted_op', 'migration', true);
DO $$
DECLARE v_dep uuid; v_staff uuid; v_acc uuid; v_pat uuid; v_app uuid; v_enc uuid;
BEGIN
    INSERT INTO departments (name) VALUES ('Test Dahiliye') RETURNING id INTO v_dep;
    INSERT INTO staff_members (role_id, first_name, last_name) SELECT id, 'Test', 'Hekim' FROM roles WHERE code = 'Physician' RETURNING id INTO v_staff;
    INSERT INTO user_accounts (staff_member_id, username, password_hash) VALUES (v_staff, 'test.hekim', '$2a$10$' || repeat('a', 53)) RETURNING id INTO v_acc;
    INSERT INTO doctor_departments (staff_member_id, department_id) VALUES (v_staff, v_dep);
    INSERT INTO physician_working_hours (staff_member_id, day_of_week, starts_at, ends_at)
    SELECT v_staff, d, TIME '08:00', TIME '17:00' FROM generate_series(1, 7) d;
    INSERT INTO patients (national_id, first_name, last_name, date_of_birth, gender, phone, address, condition_level)
    VALUES ('90000000011', 'Test', 'Hasta', DATE '1985-06-15', 'Female', '+90 555 000 00 11', 'Test adresi', 'MILD') RETURNING id INTO v_pat;
    INSERT INTO appointments (patient_id, physician_id, starts_at, ends_at)
    SELECT v_pat, v_staff, t, t + interval '15 minutes'
    FROM (SELECT (date_trunc('day', now() AT TIME ZONE 'Europe/Istanbul') + interval '1 day 10 hours') AT TIME ZONE 'Europe/Istanbul' AS t) x
    RETURNING id INTO v_app;
    UPDATE appointments SET status = 'IN_EXAMINATION' WHERE id = v_app;
    INSERT INTO encounters (appointment_id, patient_id, physician_id) VALUES (v_app, v_pat, v_staff) RETURNING id INTO v_enc;
    INSERT INTO cn_test.ids VALUES ('doc', v_acc), ('pat', v_pat), ('enc', v_enc);
END $$;
SELECT set_config('hms.trusted_op', '', true);
GRANT SELECT ON cn_test.ids TO hms_app;

-- ---------------------------------------------------------------------------- V10 catalogue
SELECT cn_test.ok('V10: the approved subset has 76 active codes',
                  (SELECT count(*) FROM icd10_codes WHERE is_active) = 76);
SELECT cn_test.ok('V10: every code has a non-blank Turkish title and a valid format',
                  NOT EXISTS (SELECT 1 FROM icd10_codes WHERE btrim(title) = '' OR code !~ '^[A-Z][0-9][0-9A-Z](\.[0-9A-Z]{1,4})?$'));
SELECT cn_test.ok('V10: the 7 codes of the local demo seed are part of the approved list',
                  (SELECT count(*) FROM icd10_codes WHERE code IN ('E11.9', 'I10', 'J00', 'J45.9', 'K29.7', 'M54.5', 'R51')) = 7);

-- ---------------------------------------------------------------------------- diagnosis: list or text (AC)
SELECT cn_test.check('Code chosen from the list: backend stores the code and its title as diagnosis',
  $q$INSERT INTO clinical_notes (encounter_id, patient_id, complaint, findings, diagnosis, icd10_code)
     SELECT (SELECT v FROM cn_test.ids WHERE k = 'enc'), (SELECT v FROM cn_test.ids WHERE k = 'pat'),
            'Boğaz ağrısı', 'Farenks hiperemik', title, code FROM icd10_codes WHERE code = 'J06.9'$q$,
  '00000');
SELECT cn_test.check('Free-text diagnosis without a code',
  $q$UPDATE clinical_notes SET diagnosis = 'Akut ÜSYE', icd10_code = NULL WHERE encounter_id = (SELECT v FROM cn_test.ids WHERE k = 'enc')$q$,
  '00000');
SELECT cn_test.check('Diagnosis text stays required in the database (HV001 on diagnosis)',
  $q$UPDATE clinical_notes SET diagnosis = '  ' WHERE encounter_id = (SELECT v FROM cn_test.ids WHERE k = 'enc')$q$,
  'HV001', 'diagnosis');

-- ---------------------------------------------------------------------------- V11: active codes only
SELECT set_config('hms.trusted_op', 'migration', true);
UPDATE icd10_codes SET is_active = false WHERE code = 'K30';
SELECT set_config('hms.trusted_op', '', true);
SELECT cn_test.check('Deactivated code is refused: HV001 on icd10_code (NOT_ALLOWED)',
  $q$UPDATE clinical_notes SET icd10_code = 'K30' WHERE encounter_id = (SELECT v FROM cn_test.ids WHERE k = 'enc')$q$,
  'HV001', 'icd10_code', '%"error": "NOT_ALLOWED", "field": "icd10Code"%');
SELECT cn_test.check('Code outside the catalogue is refused with HV001 (not a raw 23503)',
  $q$UPDATE clinical_notes SET icd10_code = 'X99' WHERE encounter_id = (SELECT v FROM cn_test.ids WHERE k = 'enc')$q$,
  'HV001', 'icd10_code');
SELECT cn_test.check('Active code accepted',
  $q$UPDATE clinical_notes SET icd10_code = 'R51' WHERE encounter_id = (SELECT v FROM cn_test.ids WHERE k = 'enc')$q$,
  '00000');
SELECT set_config('hms.trusted_op', 'migration', true);
UPDATE icd10_codes SET is_active = false WHERE code = 'R51';
SELECT set_config('hms.trusted_op', '', true);
SELECT cn_test.check('A note whose code was deactivated later can still be edited (code unchanged)',
  $q$UPDATE clinical_notes SET findings = 'Ateş yok, ense sertliği yok' WHERE encounter_id = (SELECT v FROM cn_test.ids WHERE k = 'enc')$q$,
  '00000');

-- ---------------------------------------------------------------------------- V8 behaviour unchanged
SELECT cn_test.check('V8 rule kept: blank complaint is still HV001',
  $q$UPDATE clinical_notes SET complaint = ' ' WHERE encounter_id = (SELECT v FROM cn_test.ids WHERE k = 'enc')$q$,
  'HV001', 'complaint');
SELECT cn_test.ok('No medical content in the audit log',
  NOT EXISTS (SELECT 1 FROM audit_log WHERE details::text ~ '(Boğaz|Farenks|ÜSYE|ense sertliği)'));

-- ---------------------------------------------------------------------------- results
\pset tuples_only off
\echo
SELECT n, CASE WHEN passed THEN 'PASS' ELSE 'FAIL' END AS status, label, CASE WHEN passed THEN '' ELSE info END AS info
FROM cn_test.results ORDER BY n;
SELECT count(*) FILTER (WHERE passed) AS passed, count(*) FILTER (WHERE NOT passed) AS failed FROM cn_test.results \gset
\echo Passed: :passed  Failed: :failed
ROLLBACK;
SELECT :failed = 0 AS all_tests_passed \gset
\if :all_tests_passed
    \echo ALL TESTS PASSED
\else
    \echo SOME TESTS FAILED
    DO $$ BEGIN RAISE EXCEPTION 'clinical note tests failed'; END $$;
\endif
