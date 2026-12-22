-- =============================================================================
-- HMS Community | acceptance tests for V31: reason, responsible physician and discharge summary (US-23)
-- Requirements: SRS DR-23.7 to DR-23.10
-- Run against a database migrated to V31 or later (without db/seed), as the migration owner:
--     psql -X -v ON_ERROR_STOP=1 -f db-tests/admission_details_tests.sql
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
CREATE FUNCTION ad_test.check(p_story text, p_label text, p_sql text, p_state text, p_actor text DEFAULT 'adm',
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

-- ---------------------------------------------------------------------------- A. schema
SELECT ad_test.ok('US-23', 'The new columns are optional in the database and have API names and limits',
  (SELECT string_agg(f.api_field || ':' || f.required || ':' || coalesce(f.max_length::text, '-'), ',' ORDER BY f.sort_order) FROM field_rules f
    WHERE f.table_name = 'admissions' AND f.sort_order > 2)
  = 'reason:false:1000,responsiblePhysicianId:false:-,dischargeSummary:false:4000');

-- ---------------------------------------------------------------------------- setup (trusted, synthetic)
-- phys: Physician, docr: Doctor, gone: Physician with a deactivated account. Beds b1, b2 (free), b3 (open), b4 (old), b5 (closed).
-- Admissions: open (reason, phys), old (as before V31: no details), closed (discharged with a summary).
SELECT set_config('hms.trusted_op', 'migration', true);
DO $$
DECLARE v_staff uuid; v_acc uuid; v_id uuid; v_ward uuid; r record;
BEGIN
    FOR r IN SELECT * FROM (VALUES ('adm', 'Administrator', 'Yonetici', 'a'), ('nurse', 'Nurse', 'Hemsire', 'b'),
                                   ('rec', 'Receptionist', 'Resepsiyon', 'c'), ('phys', 'Physician', 'Hekim', 'd'),
                                   ('docr', 'Doctor', 'Doktor', 'e'), ('gone', 'Physician', 'Ayrilan', 'f'))
                           t(k, role, last, ch) LOOP
        INSERT INTO staff_members (role_id, first_name, last_name)
        SELECT id, 'Test', r.last FROM roles WHERE code = r.role RETURNING id INTO v_staff;
        INSERT INTO user_accounts (staff_member_id, username, password_hash)
        VALUES (v_staff, 'adtest.' || r.k, '$2a$10$' || repeat(r.ch, 53)) RETURNING id INTO v_acc;
        INSERT INTO ad_test.ids VALUES (r.k, v_acc), (r.k || 'staff', v_staff);
    END LOOP;
    UPDATE user_accounts SET status = 'DEACTIVATED' WHERE id = ad_test.id('gone');

    INSERT INTO hospital_wards (name) VALUES ('Test Yatis Servisi') RETURNING id INTO v_ward;
    FOR r IN SELECT 'b' || i AS k FROM generate_series(1, 5) i LOOP
        INSERT INTO hospital_beds (ward_id, label) VALUES (v_ward, 'T-' || r.k) RETURNING id INTO v_id;
        INSERT INTO ad_test.ids VALUES (r.k, v_id);
    END LOOP;
    FOR r IN SELECT * FROM (VALUES ('p1', '90000000221'), ('p2', '90000000232'), ('p3', '90000000243'), ('p4', '90000000254')) t(k, nid) LOOP
        INSERT INTO patients (national_id, first_name, last_name, date_of_birth, gender, phone, address, condition_level)
        VALUES (r.nid, 'Test', 'Yatan' || r.k, DATE '1980-01-15', 'Male', '+90 555 000 05 00', 'Test adresi', 'MILD')
        RETURNING id INTO v_id;
        INSERT INTO ad_test.ids VALUES (r.k, v_id);
    END LOOP;

    INSERT INTO admissions (patient_id, bed_id, admitted_by, reason, responsible_physician_id)
    VALUES (ad_test.id('p2'), ad_test.id('b3'), ad_test.id('physstaff'), 'Zaturre takibi', ad_test.id('physstaff')) RETURNING id INTO v_id;
    INSERT INTO ad_test.ids VALUES ('open', v_id);
    INSERT INTO admissions (patient_id, bed_id, admitted_by)
    VALUES (ad_test.id('p3'), ad_test.id('b4'), ad_test.id('nursestaff')) RETURNING id INTO v_id;
    INSERT INTO ad_test.ids VALUES ('old', v_id);
    INSERT INTO admissions (patient_id, bed_id, admitted_by, reason, responsible_physician_id)
    VALUES (ad_test.id('p4'), ad_test.id('b5'), ad_test.id('physstaff'), 'Gozlem', ad_test.id('docrstaff')) RETURNING id INTO v_id;
    INSERT INTO ad_test.ids VALUES ('closed', v_id);
    UPDATE admissions SET discharged_at = now(), discharged_by = ad_test.id('admstaff'), discharge_summary = 'Sifa ile taburcu' WHERE id = v_id;
END $$;
SELECT set_config('hms.trusted_op', '', true);

-- ---------------------------------------------------------------------------- B. admission (DR-23.7, DR-23.8)
SELECT ad_test.check('US-23', 'A physician admits a patient with a reason and a responsible physician',
  $q$INSERT INTO admissions (patient_id, bed_id, reason, responsible_physician_id)
     VALUES ({p1}, {b1}, 'Ameliyat hazirligi', {docrstaff})$q$, '00000', 'phys',
  $q$SELECT a.reason = 'Ameliyat hazirligi' AND a.responsible_physician_id = {docrstaff} AND a.admitted_by = {physstaff}
            AND b.status = 'OCCUPIED' FROM admissions a JOIN hospital_beds b ON b.id = a.bed_id WHERE a.patient_id = {p1}$q$);
SELECT ad_test.check('US-23', 'A nurse admits a patient for a physician',
  $q$INSERT INTO admissions (patient_id, bed_id, reason, responsible_physician_id) VALUES ({p1}, {b1}, 'Gozlem', {physstaff})$q$, '00000', 'nurse');
SELECT ad_test.check('US-23', 'The current backend, which sends only patient and bed, keeps working',
  $q$INSERT INTO admissions (patient_id, bed_id, admitted_by) VALUES ({p1}, {b1}, (SELECT hms_actor_staff_member_id()))$q$, '00000', 'phys',
  $q$SELECT reason IS NULL AND responsible_physician_id IS NULL FROM admissions WHERE patient_id = {p1}$q$);
SELECT ad_test.check('US-23', 'A blank reason is stored as missing',
  $q$INSERT INTO admissions (patient_id, bed_id, reason) VALUES ({p1}, {b1}, '   ')$q$, '00000', 'phys',
  $q$SELECT reason IS NULL FROM admissions WHERE patient_id = {p1}$q$);
SELECT ad_test.check('US-23', 'A reason of 1000 characters is accepted',
  $q$INSERT INTO admissions (patient_id, bed_id, reason) VALUES ({p1}, {b1}, repeat('n', 1000))$q$, '00000', 'phys');
SELECT ad_test.check('US-23', 'A reason of 1001 characters is refused (HV001)',
  $q$INSERT INTO admissions (patient_id, bed_id, reason) VALUES ({p1}, {b1}, repeat('n', 1001))$q$, 'HV001', 'phys');
SELECT ad_test.check('US-23', 'A nurse cannot be the responsible physician (HV001)',
  $q$INSERT INTO admissions (patient_id, bed_id, responsible_physician_id) VALUES ({p1}, {b1}, {nursestaff})$q$, 'HV001', 'phys');
SELECT ad_test.check('US-23', 'A physician whose account is deactivated cannot be responsible (HV001)',
  $q$INSERT INTO admissions (patient_id, bed_id, responsible_physician_id) VALUES ({p1}, {b1}, {gonestaff})$q$, 'HV001', 'phys');
SELECT ad_test.check('US-23', 'An unknown person cannot be the responsible physician (HV001)',
  $q$INSERT INTO admissions (patient_id, bed_id, responsible_physician_id) VALUES ({p1}, {b1}, gen_random_uuid())$q$, 'HV001', 'phys');
SELECT ad_test.check('US-23', 'A new admission cannot carry a discharge summary (HB009)',
  $q$INSERT INTO admissions (patient_id, bed_id, discharge_summary) VALUES ({p1}, {b1}, 'Erken ozet')$q$, 'HB009', 'phys');
SELECT ad_test.check('US-23', 'A receptionist cannot admit a patient with these details (HA403)',
  $q$INSERT INTO admissions (patient_id, bed_id, reason) VALUES ({p1}, {b1}, 'Gozlem')$q$, 'HA403', 'rec');

-- ---------------------------------------------------------------------------- C. during the stay (DR-23.8)
SELECT ad_test.check('US-23', 'The patient is handed over to another physician and the reason is corrected',
  $q$UPDATE admissions SET responsible_physician_id = {docrstaff}, reason = 'Zaturre, oksijen takibi' WHERE id = {open}$q$, '00000', 'phys',
  $q$SELECT responsible_physician_id = {docrstaff} AND discharged_at IS NULL FROM admissions WHERE id = {open}$q$);
SELECT ad_test.check('US-23', 'The details of an older admission can be completed while the patient is admitted',
  $q$UPDATE admissions SET responsible_physician_id = {physstaff}, reason = 'Gozlem' WHERE id = {old}$q$, '00000', 'nurse');
SELECT ad_test.check('US-23', 'A handover to a nurse is refused (HV001)',
  $q$UPDATE admissions SET responsible_physician_id = {nursestaff} WHERE id = {open}$q$, 'HV001', 'phys');
SELECT ad_test.check('US-23', 'The summary cannot be written before the discharge (HB009)',
  $q$UPDATE admissions SET discharge_summary = 'Erken ozet' WHERE id = {open}$q$, 'HB009', 'phys');
SELECT ad_test.check('US-23', 'A receptionist cannot change the details (HA403)',
  $q$UPDATE admissions SET reason = 'Baska' WHERE id = {open}$q$, 'HA403', 'rec');
SELECT ad_test.check('US-23', 'The patient still cannot move to another bed by changing the admission (HC001)',
  $q$UPDATE admissions SET bed_id = {b2}, reason = 'Tasima' WHERE id = {open}$q$, 'HC001', 'phys');
SELECT ad_test.check('US-05', 'After the account of the responsible physician is deactivated the patient can still be discharged',
  $q$UPDATE user_accounts SET status = 'DEACTIVATED' WHERE id = {phys};
     UPDATE admissions SET discharged_at = now(), discharge_summary = 'Iyilesti', discharged_by = {admstaff} WHERE id = {open}$q$, '00000', 'adm',
  $q$SELECT responsible_physician_id = {physstaff} AND discharge_summary = 'Iyilesti' FROM admissions WHERE id = {open}$q$);

-- ---------------------------------------------------------------------------- D. discharge (DR-23.9)
SELECT ad_test.check('US-23', 'The physician discharges with a summary; the bed goes to Cleaning',
  $q$UPDATE admissions SET discharged_at = now(), discharge_summary = 'Antibiyotik tamamlandi, kontrol bir hafta sonra' WHERE id = {open}$q$,
  '00000', 'phys',
  $q$SELECT a.discharge_summary LIKE 'Antibiyotik%' AND a.discharged_by = {physstaff} AND b.status = 'CLEANING'
       FROM admissions a JOIN hospital_beds b ON b.id = a.bed_id WHERE a.id = {open}$q$);
SELECT ad_test.check('US-23', 'The current backend, which discharges without a summary, keeps working',
  $q$UPDATE admissions SET discharged_at = now(), discharged_by = (SELECT hms_actor_staff_member_id()), version = version + 1 WHERE id = {old}$q$,
  '00000', 'nurse', $q$SELECT discharged_at IS NOT NULL AND discharge_summary IS NULL FROM admissions WHERE id = {old}$q$);
SELECT ad_test.check('US-23', 'A summary of 4001 characters is refused and the patient stays admitted (HV001)',
  $q$UPDATE admissions SET discharged_at = now(), discharge_summary = repeat('o', 4001) WHERE id = {open}$q$, 'HV001', 'phys');
SELECT ad_test.check('US-23', 'After the discharge the summary cannot change (HB009)',
  $q$UPDATE admissions SET discharge_summary = 'Degisti' WHERE id = {closed}$q$, 'HB009', 'docr');
SELECT ad_test.check('US-23', 'After the discharge reason and physician cannot change, also not by the Administrator (HB009)',
  $q$UPDATE admissions SET reason = 'Degisti', responsible_physician_id = {physstaff} WHERE id = {closed}$q$, 'HB009', 'adm');

-- ---------------------------------------------------------------------------- E. deletion and audit (DR-23.10, US-03)
SELECT ad_test.check('US-05', 'A responsible physician cannot be deleted from the staff list (23503)',
  $q$SELECT hms_set_delete_reason('V31 test: staff deletion');
     DELETE FROM user_accounts WHERE id = {docr};
     DELETE FROM staff_members WHERE id = {docrstaff}$q$, '23503', 'adm');
SELECT ad_test.check('US-03', 'The admission log holds field names and the patient only, never the text',
  $q$INSERT INTO admissions (patient_id, bed_id, reason, responsible_physician_id) VALUES ({p1}, {b1}, 'GIZLI-NEDEN', {physstaff});
     UPDATE admissions SET discharged_at = now(), discharge_summary = 'GIZLI-OZET' WHERE patient_id = {p1}$q$, '00000', 'phys',
  $q$SELECT count(*) = 2 AND bool_and(l.details::text NOT LIKE '%GIZLI%') AND bool_or(l.details::text LIKE '%discharge_summary%')
            AND bool_or(l.details::text LIKE '%reason%')
       FROM audit_log l JOIN audit_entity_types t ON t.id = l.entity_type_id
      WHERE t.code = 'ADMISSION' AND l.entity_id = (SELECT id FROM admissions WHERE patient_id = {p1}) AND l.actor_user_id = {phys}$q$);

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
    DO $$ BEGIN RAISE EXCEPTION 'admission details tests failed'; END $$;
\endif
