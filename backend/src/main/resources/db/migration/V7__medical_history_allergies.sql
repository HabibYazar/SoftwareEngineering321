-- =============================================================================
-- HMS Community | Flyway migration V7
-- US-17.2 (#122/#126): tıbbi geçmiş ve alerjiler; EMR modülünün ortak altyapısı.
--
-- #124 (veri iş akışı) için henüz birleşmiş bir şema bulunmadığından tablolar EK olarak
-- burada tanımlanır. Veri politikası: bu migration tıbbi kayıt EKLEMEZ.
--
-- Silme: tıbbi kayıt satırları uygulama tarafından silinmez; kaldırılan satır removed_at
-- ile işaretlenir ve bir daha değiştirilemez. Fiziksel silme yalnızca hastanın gerekçeli
-- tam silinmesiyle (patient_delete) olur.
-- =============================================================================

SELECT set_config('hms.trusted_op', 'migration', false);

INSERT INTO hms_error_codes (sqlstate, name, http_status, message_tr, message_en, story) VALUES
('HC001', 'RECORD_LOCKED', 409,
 'Bu tıbbi kayıt artık değiştirilemez.', 'This medical record can no longer be changed.', 'US-17.1, US-17.2, US-17.3');

INSERT INTO audit_entity_types (id, code, table_name, description_tr) VALUES
(12, 'MEDICAL_RECORD',        'patient_medical_histories', 'Elektronik tıbbi kayıt'),
(13, 'MEDICAL_HISTORY_ENTRY', 'medical_history_entries',   'Tıbbi geçmiş satırı'),
(14, 'PATIENT_ALLERGY',       'patient_allergies',         'Hasta alerjisi');

-- -----------------------------------------------------------------------------
-- 1. Tablolar
-- -----------------------------------------------------------------------------
-- Hasta başına tek satır. Satırın olmaması "hiç kaydedilmedi" demektir; boş listeyle karıştırılmaz.
-- version, kaydın bütünü için iyimser kilittir.
CREATE TABLE patient_medical_histories (
    patient_id uuid        PRIMARY KEY REFERENCES patients (id) ON DELETE CASCADE,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    version    bigint      NOT NULL DEFAULT 1
);

CREATE TABLE medical_history_entries (
    id          uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
    patient_id  uuid        NOT NULL REFERENCES patient_medical_histories (patient_id) ON DELETE CASCADE,
    category    text        NOT NULL,
    description text        NOT NULL,
    removed_at  timestamptz,
    created_at  timestamptz NOT NULL DEFAULT now(),
    updated_at  timestamptz NOT NULL DEFAULT now(),
    version     bigint      NOT NULL DEFAULT 0,
    CONSTRAINT ck_medical_history_entries_category CHECK (category IN ('CHRONIC_CONDITION', 'PAST_ILLNESS', 'SURGERY')),
    CONSTRAINT ck_medical_history_entries_description CHECK (btrim(description) <> '' AND char_length(description) <= 500)
);
CREATE UNIQUE INDEX uq_medical_history_entries_active
    ON medical_history_entries (patient_id, category, lower(description COLLATE "tr-TR-x-icu")) WHERE removed_at IS NULL;

CREATE TABLE patient_allergies (
    id         uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
    patient_id uuid        NOT NULL REFERENCES patient_medical_histories (patient_id) ON DELETE CASCADE,
    type       text        NOT NULL,
    substance  text        NOT NULL,
    notes      text,
    removed_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    version    bigint      NOT NULL DEFAULT 0,
    CONSTRAINT ck_patient_allergies_type CHECK (type IN ('DRUG', 'FOOD', 'OTHER')),
    CONSTRAINT ck_patient_allergies_substance CHECK (btrim(substance) <> '' AND char_length(substance) <= 200),
    CONSTRAINT ck_patient_allergies_notes CHECK (btrim(notes) <> '' AND char_length(notes) <= 1000)
);
CREATE UNIQUE INDEX uq_patient_allergies_active
    ON patient_allergies (patient_id, type, lower(substance COLLATE "tr-TR-x-icu")) WHERE removed_at IS NULL;

INSERT INTO field_rules (table_name, column_name, api_field, data_type, label_tr, label_en, required,
                         max_length, pattern, allowed_values, min_value, max_value, unique_mode, immutable, sort_order) VALUES
('medical_history_entries', 'category',    'category',    'text', 'Kategori', 'Category',    true, NULL, NULL, '{CHRONIC_CONDITION,PAST_ILLNESS,SURGERY}', NULL, NULL, NULL, false, 1),
('medical_history_entries', 'description', 'description', 'text', 'Açıklama', 'Description', true, 500,  NULL, NULL, NULL, NULL, NULL, false, 2),
('patient_allergies', 'type',      'type',      'text', 'Alerji türü', 'Allergy type', true,  NULL, NULL, '{DRUG,FOOD,OTHER}', NULL, NULL, NULL, false, 1),
('patient_allergies', 'substance', 'substance', 'text', 'Madde',       'Substance',    true,  200,  NULL, NULL, NULL, NULL, NULL, false, 2),
('patient_allergies', 'notes',     'notes',     'text', 'Not',         'Notes',        false, 1000, NULL, NULL, NULL, NULL, NULL, false, 3);

-- -----------------------------------------------------------------------------
-- 2. Kurallar
-- -----------------------------------------------------------------------------
-- Tıbbi içerik denetim kaydına (değiştirilemez log) kopyalanmaz: yalnızca hangi alanların
-- yazıldığı ve hastanın kimliği tutulur. Argümanlar: kayıt türü, kimlik sütunu.
CREATE FUNCTION audit_clinical_change() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path = public, pg_temp
AS $$
DECLARE
    v_exclude text[] := ARRAY['created_at', 'updated_at', 'version'];
    v_new     jsonb;
    v_old     jsonb;
    v_fields  jsonb;
BEGIN
    IF TG_OP <> 'DELETE' THEN
        v_new := jsonb_strip_nulls(to_jsonb(NEW) - v_exclude);
    END IF;
    IF TG_OP <> 'INSERT' THEN
        v_old := jsonb_strip_nulls(to_jsonb(OLD) - v_exclude);
    END IF;

    SELECT jsonb_agg(k.key ORDER BY k.key)
      INTO v_fields
      FROM (SELECT jsonb_object_keys(coalesce(v_new, '{}') || coalesce(v_old, '{}')) AS key) k
     WHERE TG_OP <> 'UPDATE' OR (v_new -> k.key) IS DISTINCT FROM (v_old -> k.key);
    IF v_fields IS NULL THEN
        RETURN NULL;
    END IF;

    PERFORM audit_write(hms_actor_id(),
                        CASE TG_OP WHEN 'INSERT' THEN 'RECORD_CREATE' WHEN 'UPDATE' THEN 'RECORD_UPDATE' ELSE 'RECORD_DELETE' END,
                        TG_ARGV[0], (coalesce(v_new, v_old) ->> TG_ARGV[1])::uuid,
                        jsonb_strip_nulls(jsonb_build_object(
                            'fields',    v_fields,
                            'patientId', coalesce(v_new, v_old) ->> 'patient_id',
                            'reason',    CASE WHEN TG_OP = 'DELETE' THEN hms_delete_reason() END)),
                        'SUCCESS', hms_session_id());
    RETURN NULL;
END
$$;

-- Satır başka hastaya taşınamaz; kaldırılmış satır bir daha değiştirilemez.
CREATE FUNCTION clinical_entry_rules() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path = public, pg_temp
AS $$
BEGIN
    IF OLD.removed_at IS NOT NULL OR (NEW.id, NEW.patient_id) IS DISTINCT FROM (OLD.id, OLD.patient_id) THEN
        RAISE EXCEPTION USING ERRCODE = 'HC001', MESSAGE = format('RECORD_LOCKED: %s', TG_TABLE_NAME);
    END IF;
    RETURN NEW;
END
$$;

CREATE TRIGGER trg_10_patient_medical_histories_guard BEFORE INSERT OR UPDATE OR DELETE ON patient_medical_histories
    FOR EACH ROW EXECUTE FUNCTION hms_guard('CLINICAL_RECORD_EDIT', 'CLINICAL_RECORD_EDIT', 'PATIENT_DELETE', 'REASON');
CREATE TRIGGER trg_40_patient_medical_histories_touch BEFORE INSERT OR UPDATE ON patient_medical_histories
    FOR EACH ROW EXECUTE FUNCTION hms_touch();
CREATE TRIGGER trg_90_patient_medical_histories_audit AFTER INSERT OR UPDATE OR DELETE ON patient_medical_histories
    FOR EACH ROW EXECUTE FUNCTION audit_clinical_change('MEDICAL_RECORD', 'patient_id');

CREATE TRIGGER trg_10_medical_history_entries_guard BEFORE INSERT OR UPDATE OR DELETE ON medical_history_entries
    FOR EACH ROW EXECUTE FUNCTION hms_guard('CLINICAL_RECORD_EDIT', 'CLINICAL_RECORD_EDIT', 'PATIENT_DELETE', 'REASON');
CREATE TRIGGER trg_20_medical_history_entries_rules BEFORE UPDATE ON medical_history_entries
    FOR EACH ROW EXECUTE FUNCTION clinical_entry_rules();
CREATE TRIGGER trg_30_medical_history_entries_validate BEFORE INSERT OR UPDATE ON medical_history_entries
    FOR EACH ROW EXECUTE FUNCTION hms_validate_row();
CREATE TRIGGER trg_40_medical_history_entries_touch BEFORE INSERT OR UPDATE ON medical_history_entries
    FOR EACH ROW EXECUTE FUNCTION hms_touch();
CREATE TRIGGER trg_90_medical_history_entries_audit AFTER INSERT OR UPDATE OR DELETE ON medical_history_entries
    FOR EACH ROW EXECUTE FUNCTION audit_clinical_change('MEDICAL_HISTORY_ENTRY', 'id');

CREATE TRIGGER trg_10_patient_allergies_guard BEFORE INSERT OR UPDATE OR DELETE ON patient_allergies
    FOR EACH ROW EXECUTE FUNCTION hms_guard('CLINICAL_RECORD_EDIT', 'CLINICAL_RECORD_EDIT', 'PATIENT_DELETE', 'REASON');
CREATE TRIGGER trg_20_patient_allergies_rules BEFORE UPDATE ON patient_allergies
    FOR EACH ROW EXECUTE FUNCTION clinical_entry_rules();
CREATE TRIGGER trg_30_patient_allergies_validate BEFORE INSERT OR UPDATE ON patient_allergies
    FOR EACH ROW EXECUTE FUNCTION hms_validate_row();
CREATE TRIGGER trg_40_patient_allergies_touch BEFORE INSERT OR UPDATE ON patient_allergies
    FOR EACH ROW EXECUTE FUNCTION hms_touch();
CREATE TRIGGER trg_90_patient_allergies_audit AFTER INSERT OR UPDATE OR DELETE ON patient_allergies
    FOR EACH ROW EXECUTE FUNCTION audit_clinical_change('PATIENT_ALLERGY', 'id');

-- -----------------------------------------------------------------------------
-- 3. İzinler: tıbbi kayıt yalnızca hekime verilir. Administrator V1 kuralıyla otomatik alır.
-- -----------------------------------------------------------------------------
INSERT INTO permissions (id, code, module, story, description_tr, description_en) VALUES
(17, 'CLINICAL_RECORD_VIEW', 'records', 'US-17.1, US-17.2, US-17.3, US-18', 'Hastanın tıbbi kaydını görme', 'View a patient''s medical record'),
(18, 'CLINICAL_RECORD_EDIT', 'records', 'US-17.2, US-17.3', 'Tıbbi geçmiş, alerji, ilaç ve rapor kaydetme', 'Record medical history, allergies, medications and reports');

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
JOIN permissions p ON p.code IN ('CLINICAL_RECORD_VIEW', 'CLINICAL_RECORD_EDIT')
WHERE r.code = 'Physician';

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'hms_app') THEN
        GRANT SELECT, INSERT, UPDATE ON patient_medical_histories, medical_history_entries, patient_allergies TO hms_app;
    END IF;
END
$$;

SELECT set_config('hms.trusted_op', '', false);
