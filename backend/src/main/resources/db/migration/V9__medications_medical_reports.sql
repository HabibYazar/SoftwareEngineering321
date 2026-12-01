-- =============================================================================
-- HMS Community | Flyway migration V9
-- US-17.3 (#129/#133): ilaç geçmişi ve tıbbi raporlar.
--
-- #131 (veri iş akışı) için henüz birleşmiş bir şema bulunmadığından tablolar EK olarak burada
-- tanımlanır. PDF eklerinin neden veritabanında saklandığı: docs/adr/0005-medical-report-storage.md.
-- Veri politikası: bu migration ilaç, rapor veya dosya EKLEMEZ.
-- =============================================================================

SELECT set_config('hms.trusted_op', 'migration', false);

INSERT INTO audit_entity_types (id, code, table_name, description_tr) VALUES
(17, 'PATIENT_MEDICATION', 'patient_medications', 'Hasta ilacı'),
(18, 'MEDICAL_REPORT',     'medical_reports',     'Tıbbi rapor');

-- -----------------------------------------------------------------------------
-- 1. İlaçlar. end_date boş veya bugün/gelecekte ise ilaç "güncel", geçmişteyse "geçmiş"tir.
-- -----------------------------------------------------------------------------
CREATE TABLE patient_medications (
    id         uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
    patient_id uuid        NOT NULL REFERENCES patients (id) ON DELETE CASCADE,
    name       text        NOT NULL,
    dosage     text,
    start_date date        NOT NULL,
    end_date   date,
    notes      text,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    version    bigint      NOT NULL DEFAULT 0,
    CONSTRAINT ck_patient_medications_name   CHECK (btrim(name) <> '' AND char_length(name) <= 200),
    CONSTRAINT ck_patient_medications_dosage CHECK (btrim(dosage) <> '' AND char_length(dosage) <= 200),
    CONSTRAINT ck_patient_medications_notes  CHECK (btrim(notes) <> '' AND char_length(notes) <= 1000),
    CONSTRAINT ck_patient_medications_start  CHECK (start_date >= DATE '1900-01-01'),
    CONSTRAINT ck_patient_medications_period CHECK (end_date IS NULL OR end_date >= start_date)
);
CREATE INDEX idx_patient_medications_patient ON patient_medications (patient_id, start_date);

-- -----------------------------------------------------------------------------
-- 2. Raporlar (değiştirilemez) ve PDF ekleri
-- -----------------------------------------------------------------------------
-- Rapor metin, PDF eki veya ikisini birden içerir. Dosya bilgisi raporda, içerik ayrı tablodadır;
-- listeleme hiçbir zaman dosya içeriğini okumaz.
CREATE TABLE medical_reports (
    id          uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
    patient_id  uuid        NOT NULL REFERENCES patients (id) ON DELETE CASCADE,
    author_id   uuid        NOT NULL REFERENCES staff_members (id),
    type        text        NOT NULL,
    title       text        NOT NULL,
    report_date date        NOT NULL,
    content     text,
    file_name   text,
    file_size   integer,
    file_sha256 text,
    created_at  timestamptz NOT NULL DEFAULT now(),
    updated_at  timestamptz NOT NULL DEFAULT now(),
    version     bigint      NOT NULL DEFAULT 0,
    CONSTRAINT ck_medical_reports_type    CHECK (type IN ('SICK_LEAVE', 'HEALTH', 'OTHER')),
    CONSTRAINT ck_medical_reports_title   CHECK (btrim(title) <> '' AND char_length(title) <= 200),
    CONSTRAINT ck_medical_reports_date    CHECK (report_date >= DATE '1900-01-01'),
    CONSTRAINT ck_medical_reports_content CHECK (btrim(content) <> '' AND char_length(content) <= 10000),
    CONSTRAINT ck_medical_reports_file CHECK (
        (file_name IS NULL AND file_size IS NULL AND file_sha256 IS NULL)
        OR (file_name ~ '^[^/\\[:cntrl:]]{1,150}$' AND file_size BETWEEN 1 AND 5242880 AND file_sha256 ~ '^[0-9a-f]{64}$')),
    CONSTRAINT ck_medical_reports_not_empty CHECK (content IS NOT NULL OR file_name IS NOT NULL)
);
CREATE INDEX idx_medical_reports_patient ON medical_reports (patient_id, report_date, created_at);

CREATE TABLE medical_report_files (
    report_id uuid  PRIMARY KEY REFERENCES medical_reports (id) ON DELETE CASCADE,
    content   bytea NOT NULL,
    CONSTRAINT ck_medical_report_files_size CHECK (octet_length(content) BETWEEN 1 AND 5242880),
    CONSTRAINT ck_medical_report_files_pdf  CHECK (substring(content FROM 1 FOR 5) = '\x255044462d'::bytea)   -- %PDF-
);

INSERT INTO field_rules (table_name, column_name, api_field, data_type, label_tr, label_en, required,
                         max_length, pattern, allowed_values, min_value, max_value, unique_mode, immutable, sort_order) VALUES
('patient_medications', 'name',       'name',       'text', 'İlaç adı',     'Medication name', true,  200,  NULL, NULL, NULL, NULL, NULL, false, 1),
('patient_medications', 'dosage',     'dosage',     'text', 'Doz',          'Dosage',          false, 200,  NULL, NULL, NULL, NULL, NULL, false, 2),
('patient_medications', 'start_date', 'startDate',  'date', 'Başlangıç',    'Start date',      true,  NULL, NULL, NULL, '1900-01-01', NULL, NULL, false, 3),
('patient_medications', 'notes',      'notes',      'text', 'Not',          'Notes',           false, 1000, NULL, NULL, NULL, NULL, NULL, false, 4),
('medical_reports', 'type',        'type',       'text', 'Rapor türü',   'Report type', true,  NULL,  NULL, '{SICK_LEAVE,HEALTH,OTHER}', NULL, NULL, NULL, false, 1),
('medical_reports', 'title',       'title',      'text', 'Başlık',       'Title',       true,  200,   NULL, NULL, NULL, NULL, NULL, false, 2),
('medical_reports', 'report_date', 'reportDate', 'date', 'Rapor tarihi', 'Report date', true,  NULL,  NULL, NULL, '1900-01-01', NULL, NULL, false, 3),
('medical_reports', 'content',     'content',    'text', 'İçerik',       'Content',     false, 10000, NULL, NULL, NULL, NULL, NULL, false, 4);

-- -----------------------------------------------------------------------------
-- 3. Kurallar
-- -----------------------------------------------------------------------------
CREATE FUNCTION clinical_record_locked() RETURNS trigger
    LANGUAGE plpgsql
AS $$
BEGIN
    RAISE EXCEPTION USING ERRCODE = 'HC001', MESSAGE = format('RECORD_LOCKED: %s', TG_TABLE_NAME);
END
$$;

-- Raporu yalnızca yazarı (işlemi yapan hekimin kendisi) ekleyebilir.
CREATE FUNCTION medical_reports_guard() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path = public, pg_temp
AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        IF hms_trusted_op() = '' THEN
            PERFORM hms_require_permission('PATIENT_DELETE');
        END IF;
        PERFORM hms_require_delete_reason(TG_TABLE_NAME);
        RETURN OLD;
    END IF;
    IF hms_trusted_op() = '' THEN
        PERFORM hms_require_permission('CLINICAL_RECORD_EDIT');
        PERFORM hms_require_assigned_physician(NEW.author_id);
    END IF;
    RETURN NEW;
END
$$;

-- Dosya, raporunda yazan boyut ve özetle birebir aynı olmalıdır ve yalnızca raporun yazarı ekleyebilir.
CREATE FUNCTION medical_report_files_guard() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path = public, pg_temp
AS $$
DECLARE
    v_author uuid;
    v_size   integer;
    v_sha256 text;
BEGIN
    IF TG_OP = 'DELETE' THEN
        IF hms_trusted_op() = '' THEN
            PERFORM hms_require_permission('PATIENT_DELETE');
        END IF;
        PERFORM hms_require_delete_reason(TG_TABLE_NAME);
        RETURN OLD;
    END IF;
    IF hms_trusted_op() = '' THEN
        PERFORM hms_require_permission('CLINICAL_RECORD_EDIT');
    END IF;
    SELECT r.author_id, r.file_size, r.file_sha256 INTO v_author, v_size, v_sha256
      FROM medical_reports r WHERE r.id = NEW.report_id;
    IF NOT FOUND THEN
        RETURN NEW;   -- rapor yok: yabancı anahtar 23503 ile reddeder
    END IF;
    IF hms_trusted_op() = '' THEN
        PERFORM hms_require_assigned_physician(v_author);
    END IF;
    IF v_size IS DISTINCT FROM octet_length(NEW.content)
       OR v_sha256 IS DISTINCT FROM encode(sha256(NEW.content), 'hex') THEN
        RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'medical_report_files: content does not match the report';
    END IF;
    RETURN NEW;
END
$$;

CREATE TRIGGER trg_10_patient_medications_guard BEFORE INSERT OR UPDATE OR DELETE ON patient_medications
    FOR EACH ROW EXECUTE FUNCTION hms_guard('CLINICAL_RECORD_EDIT', 'CLINICAL_RECORD_EDIT', 'PATIENT_DELETE', 'REASON');
CREATE TRIGGER trg_20_patient_medications_identity BEFORE UPDATE ON patient_medications
    FOR EACH ROW WHEN ((NEW.id, NEW.patient_id) IS DISTINCT FROM (OLD.id, OLD.patient_id))
    EXECUTE FUNCTION clinical_record_locked();
CREATE TRIGGER trg_30_patient_medications_validate BEFORE INSERT OR UPDATE ON patient_medications
    FOR EACH ROW EXECUTE FUNCTION hms_validate_row();
CREATE TRIGGER trg_40_patient_medications_touch BEFORE INSERT OR UPDATE ON patient_medications
    FOR EACH ROW EXECUTE FUNCTION hms_touch();
CREATE TRIGGER trg_90_patient_medications_audit AFTER INSERT OR UPDATE OR DELETE ON patient_medications
    FOR EACH ROW EXECUTE FUNCTION audit_clinical_change('PATIENT_MEDICATION', 'id');

CREATE TRIGGER trg_10_medical_reports_guard BEFORE INSERT OR DELETE ON medical_reports
    FOR EACH ROW EXECUTE FUNCTION medical_reports_guard();
CREATE TRIGGER trg_20_medical_reports_immutable BEFORE UPDATE ON medical_reports
    FOR EACH ROW EXECUTE FUNCTION clinical_record_locked();
CREATE TRIGGER trg_30_medical_reports_validate BEFORE INSERT ON medical_reports
    FOR EACH ROW EXECUTE FUNCTION hms_validate_row();
CREATE TRIGGER trg_40_medical_reports_touch BEFORE INSERT ON medical_reports
    FOR EACH ROW EXECUTE FUNCTION hms_touch();
CREATE TRIGGER trg_90_medical_reports_audit AFTER INSERT OR DELETE ON medical_reports
    FOR EACH ROW EXECUTE FUNCTION audit_clinical_change('MEDICAL_REPORT', 'id');

CREATE TRIGGER trg_10_medical_report_files_guard BEFORE INSERT OR DELETE ON medical_report_files
    FOR EACH ROW EXECUTE FUNCTION medical_report_files_guard();
CREATE TRIGGER trg_20_medical_report_files_immutable BEFORE UPDATE ON medical_report_files
    FOR EACH ROW EXECUTE FUNCTION clinical_record_locked();

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'hms_app') THEN
        GRANT SELECT, INSERT, UPDATE ON patient_medications TO hms_app;
        -- Raporlar ve ekleri değiştirilemez: UPDATE yetkisi verilmez.
        GRANT SELECT, INSERT ON medical_reports, medical_report_files TO hms_app;
    END IF;
END
$$;

SELECT set_config('hms.trusted_op', '', false);
