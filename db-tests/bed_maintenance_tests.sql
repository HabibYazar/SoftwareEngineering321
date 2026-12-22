-- =============================================================================
-- HMS Community | acceptance tests for V30: maintenance plan of an out-of-service bed (US-24)
-- Requirements: SRS DR-24.7 to DR-24.10
-- Run against a database migrated to V30 or later (without db/seed), as the migration owner:
--     psql -X -v ON_ERROR_STOP=1 -f db-tests/bed_maintenance_tests.sql
-- Scenarios run as the backend role hms_app. Each scenario is undone after it runs.
-- Everything runs in ONE transaction that is rolled back at the end (no test data kept).
-- =============================================================================
\set ON_ERROR_STOP 1
\pset pager off
\pset tuples_only on
\pset footer off
BEGIN;

CREATE SCHEMA mt_test;
CREATE TABLE mt_test.results (n serial PRIMARY KEY, story text, label text, passed boolean, info text);
CREATE TABLE mt_test.ids (k text PRIMARY KEY, v uuid);

CREATE FUNCTION mt_test.ok(p_story text, p_label text, p_pass boolean, p_info text DEFAULT '') RETURNS void
    LANGUAGE sql AS $$ INSERT INTO mt_test.results (story, label, passed, info) VALUES (p_story, p_label, coalesce(p_pass, false), p_info) $$;

CREATE FUNCTION mt_test.id(p_key text) RETURNS uuid
    LANGUAGE sql STABLE AS $$ SELECT v FROM mt_test.ids WHERE k = p_key $$;

-- Replaces {key} placeholders with the ids of the setup and {today} with the date in hospital time.
CREATE FUNCTION mt_test.sql(p_template text) RETURNS text
    LANGUAGE plpgsql STABLE AS $$
DECLARE
    v_sql text := p_template;
    r     record;
BEGIN
    FOR r IN SELECT k, v FROM mt_test.ids LOOP
        v_sql := replace(v_sql, '{' || r.k || '}', quote_literal(r.v) || '::uuid');
    END LOOP;
    v_sql := replace(v_sql, '{today}', quote_literal((now() AT TIME ZONE 'Europe/Istanbul')::date) || '::date');
    RETURN v_sql;
END $$;

-- Runs p_sql as hms_app (actor: account p_actor) and expects SQLSTATE p_state ('00000' = success).
-- On success, p_verify (run as the owner) must return true.
CREATE FUNCTION mt_test.check(p_story text, p_label text, p_sql text, p_state text, p_actor text DEFAULT 'adm',
                              p_verify text DEFAULT NULL) RETURNS void
    LANGUAGE plpgsql AS $$
DECLARE
    v_sql     text := mt_test.sql(p_sql);
    v_verify  text := mt_test.sql(p_verify);
    v_ok      boolean := true;
    v_state   text;
    v_message text;
BEGIN
    BEGIN
        PERFORM hms_set_context(mt_test.id(p_actor), NULL);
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
    INSERT INTO mt_test.results (story, label, passed, info) VALUES (p_story, p_label,
        v_state = p_state AND coalesce(v_ok, false),
        format('state=%s verify=%s message=%s', v_state, v_ok, left(v_message, 300)));
END $$;

-- ---------------------------------------------------------------------------- A. schema and permission
SELECT mt_test.ok('US-24', 'The plan columns are optional and have API names and labels',
  (SELECT string_agg(f.api_field || ':' || f.required, ',' ORDER BY f.sort_order) FROM field_rules f
    WHERE f.table_name = 'hospital_beds' AND f.column_name LIKE 'maintenance%') = 'maintenanceResponsibleId:false,maintenanceDueOn:false');
SELECT mt_test.ok('US-24', 'Planning uses BED_STATUS_MANAGE, held by the Administrator and the Nurse',
  (SELECT string_agg(r.code, ',' ORDER BY r.code)
   FROM role_permissions rp JOIN roles r ON r.id = rp.role_id JOIN permissions p ON p.id = rp.permission_id
   WHERE p.code = 'BED_STATUS_MANAGE') = 'Administrator,Nurse');

-- ---------------------------------------------------------------------------- setup (trusted, synthetic)
-- Beds: free (AVAILABLE), dirty (CLEANING), broken (OUT_OF_SERVICE without a plan), planned (OUT_OF_SERVICE with
-- helper as responsible and an end date in 3 days), late (OUT_OF_SERVICE, end date 2 days ago).
-- gone: a nurse whose account is deactivated; noacc: a staff member without an account.
SELECT set_config('hms.trusted_op', 'migration', true);
DO $$
DECLARE v_staff uuid; v_acc uuid; v_id uuid; v_ward uuid; v_today date := (now() AT TIME ZONE 'Europe/Istanbul')::date; r record;
BEGIN
    FOR r IN SELECT * FROM (VALUES ('adm', 'Administrator', 'Yonetici', 'a'), ('nurse', 'Nurse', 'Hemsire', 'b'),
                                   ('clean', 'CleaningStaff', 'Temizlik', 'c'), ('rec', 'Receptionist', 'Resepsiyon', 'd'),
                                   ('phys', 'Physician', 'Hekim', 'e'), ('helper', 'PatientCareAssistant', 'Bakim', 'f'),
                                   ('gone', 'Nurse', 'Ayrilan', 'g'))
                           t(k, role, last, ch) LOOP
        INSERT INTO staff_members (role_id, first_name, last_name)
        SELECT id, 'Test', r.last FROM roles WHERE code = r.role RETURNING id INTO v_staff;
        INSERT INTO user_accounts (staff_member_id, username, password_hash)
        VALUES (v_staff, 'mttest.' || r.k, '$2a$10$' || repeat(r.ch, 53)) RETURNING id INTO v_acc;
        INSERT INTO mt_test.ids VALUES (r.k, v_acc), (r.k || 'staff', v_staff);
    END LOOP;
    UPDATE user_accounts SET status = 'DEACTIVATED' WHERE id = mt_test.id('gone');
    INSERT INTO staff_members (role_id, first_name, last_name)
    SELECT id, 'Test', 'Hesapsiz' FROM roles WHERE code = 'Nurse' RETURNING id INTO v_staff;
    INSERT INTO mt_test.ids VALUES ('noaccstaff', v_staff);

    INSERT INTO hospital_wards (name) VALUES ('Test Bakim Servisi') RETURNING id INTO v_ward;
    INSERT INTO mt_test.ids VALUES ('ward', v_ward);
    FOR r IN SELECT * FROM (VALUES ('free', 'AVAILABLE', NULL, NULL, NULL), ('broken', 'OUT_OF_SERVICE', 'Fren arizali', NULL, NULL),
                                   ('planned', 'OUT_OF_SERVICE', 'Motor degisecek', 'helperstaff', 3),
                                   ('late', 'OUT_OF_SERVICE', 'Parca bekleniyor', 'nursestaff', 0))
                           t(k, status, reason, who, days) LOOP
        INSERT INTO hospital_beds (ward_id, label, status, status_reason, maintenance_responsible_id, maintenance_due_on)
        VALUES (v_ward, 'T-' || r.k, r.status, r.reason, mt_test.id(r.who), v_today + r.days::int) RETURNING id INTO v_id;
        INSERT INTO mt_test.ids VALUES (r.k, v_id);
    END LOOP;
    INSERT INTO hospital_beds (ward_id, label) VALUES (v_ward, 'T-dirty') RETURNING id INTO v_id;
    INSERT INTO mt_test.ids VALUES ('dirty', v_id);
    UPDATE hospital_beds SET status = 'CLEANING' WHERE id = v_id;
END $$;
-- Time passes: the end date of the bed "late" is now two days ago.
ALTER TABLE hospital_beds DISABLE TRIGGER trg_35_hospital_beds_maintenance;
UPDATE hospital_beds SET maintenance_due_on = maintenance_due_on - 2 WHERE id = mt_test.id('late');
ALTER TABLE hospital_beds ENABLE TRIGGER trg_35_hospital_beds_maintenance;
SELECT set_config('hms.trusted_op', '', true);

-- ---------------------------------------------------------------------------- B. planning (DR-24.7, DR-24.8)
SELECT mt_test.check('US-24', 'A nurse takes a bed out of service with reason, responsible person and expected end date',
  $q$UPDATE hospital_beds SET status = 'OUT_OF_SERVICE', status_reason = 'Teker kirik', maintenance_responsible_id = {helperstaff},
            maintenance_due_on = {today} + 5 WHERE id = {free}$q$, '00000', 'nurse',
  $q$SELECT status = 'OUT_OF_SERVICE' AND maintenance_responsible_id = {helperstaff} AND maintenance_due_on = {today} + 5
            AND status_changed_by = {nursestaff} FROM hospital_beds WHERE id = {free}$q$);
SELECT mt_test.check('US-24', 'The current backend, which sends only status and reason, keeps working',
  $q$UPDATE hospital_beds SET status = 'OUT_OF_SERVICE', status_reason = 'Teker kirik', version = version + 1 WHERE id = {free}$q$,
  '00000', 'nurse',
  $q$SELECT maintenance_responsible_id IS NULL AND maintenance_due_on IS NULL FROM hospital_beds WHERE id = {free}$q$);
SELECT mt_test.check('US-24', 'A plan can be added later to a bed that is already out of service',
  $q$UPDATE hospital_beds SET maintenance_responsible_id = {nursestaff}, maintenance_due_on = {today} WHERE id = {broken}$q$, '00000', 'nurse',
  $q$SELECT status = 'OUT_OF_SERVICE' AND status_reason = 'Fren arizali' AND maintenance_due_on = {today} FROM hospital_beds WHERE id = {broken}$q$);
SELECT mt_test.check('US-24', 'Changing only the reason keeps the plan',
  $q$UPDATE hospital_beds SET status = 'OUT_OF_SERVICE', status_reason = 'Yeni motor bekleniyor' WHERE id = {planned}$q$, '00000', 'adm',
  $q$SELECT maintenance_responsible_id = {helperstaff} AND maintenance_due_on = {today} + 3 FROM hospital_beds WHERE id = {planned}$q$);
SELECT mt_test.check('US-24', 'The end date can be moved and the person changed',
  $q$UPDATE hospital_beds SET maintenance_due_on = {today} + 9, maintenance_responsible_id = {noaccstaff} WHERE id = {planned}$q$, '00000', 'nurse');
SELECT mt_test.check('US-24', 'Responsible person and end date can be removed again',
  $q$UPDATE hospital_beds SET maintenance_due_on = NULL, maintenance_responsible_id = NULL WHERE id = {planned}$q$, '00000', 'nurse',
  $q$SELECT status = 'OUT_OF_SERVICE' AND maintenance_due_on IS NULL FROM hospital_beds WHERE id = {planned}$q$);
SELECT mt_test.check('US-24', 'The Administrator adds a new bed that is out of service with a plan',
  $q$INSERT INTO hospital_beds (ward_id, label, status, status_reason, maintenance_responsible_id, maintenance_due_on)
     VALUES ({ward}, 'T-new', 'OUT_OF_SERVICE', 'Kurulum', {helperstaff}, {today} + 1)$q$, '00000', 'adm');
SELECT mt_test.check('US-24', 'An end date in the past is refused (HV001)',
  $q$UPDATE hospital_beds SET maintenance_due_on = {today} - 1 WHERE id = {broken}$q$, 'HV001', 'nurse');
SELECT mt_test.check('US-24', 'A person whose account is deactivated cannot be responsible (HV001)',
  $q$UPDATE hospital_beds SET maintenance_responsible_id = {gonestaff} WHERE id = {broken}$q$, 'HV001', 'nurse');
SELECT mt_test.check('US-24', 'An unknown person cannot be responsible (HV001)',
  $q$UPDATE hospital_beds SET maintenance_responsible_id = gen_random_uuid() WHERE id = {broken}$q$, 'HV001', 'nurse');
SELECT mt_test.check('US-24', 'Out of Service still needs a reason (HV001)',
  $q$UPDATE hospital_beds SET status = 'OUT_OF_SERVICE', maintenance_due_on = {today} WHERE id = {free}$q$, 'HV001', 'nurse');
SELECT mt_test.check('US-24', 'An available bed cannot have a plan (HB010)',
  $q$UPDATE hospital_beds SET maintenance_due_on = {today} + 1 WHERE id = {free}$q$, 'HB010', 'nurse');
SELECT mt_test.check('US-24', 'A bed in cleaning cannot have a responsible person (HB010)',
  $q$UPDATE hospital_beds SET maintenance_responsible_id = {helperstaff} WHERE id = {dirty}$q$, 'HB010', 'nurse');

-- ---------------------------------------------------------------------------- C. overdue work and end of the work (DR-24.8, DR-24.9)
SELECT mt_test.check('US-24', 'An overdue bed can still be edited: the reason changes, the old end date stays',
  $q$UPDATE hospital_beds SET status_reason = 'Parca yarin gelecek' WHERE id = {late}$q$, '00000', 'nurse',
  $q$SELECT maintenance_due_on = {today} - 2 FROM hospital_beds WHERE id = {late}$q$);
SELECT mt_test.check('US-24', 'Finishing the work: the bed becomes Available, the plan is cleared, the maintenance time is stored',
  $q$UPDATE hospital_beds SET status = 'AVAILABLE', status_reason = NULL WHERE id = {late}$q$, '00000', 'nurse',
  $q$SELECT status = 'AVAILABLE' AND status_reason IS NULL AND maintenance_responsible_id IS NULL AND maintenance_due_on IS NULL
            AND last_maintenance_at = now() FROM hospital_beds WHERE id = {late}$q$);
SELECT mt_test.check('US-24', 'After the work a bed can also go to Cleaning; the plan is cleared',
  $q$UPDATE hospital_beds SET status = 'CLEANING' WHERE id = {planned}$q$, '00000', 'nurse',
  $q$SELECT maintenance_responsible_id IS NULL AND maintenance_due_on IS NULL FROM hospital_beds WHERE id = {planned}$q$);
SELECT mt_test.check('US-24', 'A new plan cannot be sent together with Available (HB010)',
  $q$UPDATE hospital_beds SET status = 'AVAILABLE', maintenance_due_on = {today} + 1 WHERE id = {planned}$q$, 'HB010', 'nurse');
SELECT mt_test.check('US-24', 'Worklist: the earliest end date first, beds without a date last, overdue beds recognizable',
  $q$SELECT 1$q$, '00000', 'nurse',
  $q$SELECT string_agg(b.label || CASE WHEN b.maintenance_due_on < {today} THEN '!' ELSE '' END, ','
                       ORDER BY b.maintenance_due_on NULLS LAST) = 'T-late!,T-planned,T-broken'
       FROM hospital_beds b WHERE b.ward_id = {ward} AND b.status = 'OUT_OF_SERVICE'$q$);

-- ---------------------------------------------------------------------------- D. permissions (DR-24.7)
SELECT mt_test.check('US-24', 'Cleaning staff cannot plan maintenance (HA403)',
  $q$UPDATE hospital_beds SET maintenance_due_on = {today} + 1 WHERE id = {broken}$q$, 'HA403', 'clean');
SELECT mt_test.check('US-24', 'A physician cannot plan maintenance (HA403)',
  $q$UPDATE hospital_beds SET maintenance_responsible_id = {helperstaff} WHERE id = {broken}$q$, 'HA403', 'phys');
SELECT mt_test.check('US-24', 'A receptionist cannot remove a plan (HA403)',
  $q$UPDATE hospital_beds SET maintenance_responsible_id = NULL WHERE id = {planned}$q$, 'HA403', 'rec');
SELECT mt_test.check('US-24', 'Cleaning staff cannot finish maintenance (HA403)',
  $q$UPDATE hospital_beds SET status = 'AVAILABLE' WHERE id = {planned}$q$, 'HA403', 'clean');
SELECT mt_test.check('US-05', 'Deleting the staff record keeps the bed out of service without a responsible person',
  $q$UPDATE hospital_beds SET maintenance_responsible_id = {noaccstaff} WHERE id = {planned};
     SELECT hms_set_delete_reason('V30 test: staff deletion');
     DELETE FROM staff_members WHERE id = {noaccstaff}$q$, '00000', 'adm',
  $q$SELECT status = 'OUT_OF_SERVICE' AND maintenance_responsible_id IS NULL AND maintenance_due_on = {today} + 3
       FROM hospital_beds WHERE id = {planned}$q$);

-- ---------------------------------------------------------------------------- E. audit (DR-24.10, US-03)
SELECT mt_test.check('US-03', 'A plan is logged with the actor and the values before and after',
  $q$UPDATE hospital_beds SET maintenance_responsible_id = {nursestaff}, maintenance_due_on = {today} + 1 WHERE id = {planned}$q$, '00000', 'nurse',
  $q$SELECT count(*) = 1 AND bool_and(l.details -> 'changes' = jsonb_build_object(
                 'maintenance_responsible_id', jsonb_build_array({helperstaff}, {nursestaff}),
                 'maintenance_due_on', jsonb_build_array({today} + 3, {today} + 1)))
       FROM audit_log l WHERE l.entity_id = {planned} AND l.actor_user_id = {nurse}$q$);
SELECT mt_test.check('US-03', 'The end of the work logs the cleared plan together with the new status',
  $q$UPDATE hospital_beds SET status = 'AVAILABLE' WHERE id = {planned}$q$, '00000', 'nurse',
  $q$SELECT count(*) = 1 AND bool_and(l.details -> 'changes' ?& ARRAY['status', 'status_reason', 'maintenance_responsible_id', 'maintenance_due_on'])
       FROM audit_log l WHERE l.entity_id = {planned} AND l.actor_user_id = {nurse}$q$);

-- ---------------------------------------------------------------------------- results
\pset tuples_only off
\echo
SELECT n, story, CASE WHEN passed THEN 'PASS' ELSE 'FAIL' END AS status, label, CASE WHEN passed THEN '' ELSE info END AS info
FROM mt_test.results ORDER BY n;
SELECT count(*) FILTER (WHERE passed) AS passed, count(*) FILTER (WHERE NOT passed) AS failed FROM mt_test.results \gset
\echo Passed: :passed  Failed: :failed
ROLLBACK;
SELECT :failed = 0 AS all_tests_passed \gset
\if :all_tests_passed
    \echo ALL TESTS PASSED
\else
    \echo SOME TESTS FAILED
    DO $$ BEGIN RAISE EXCEPTION 'bed maintenance tests failed'; END $$;
\endif
