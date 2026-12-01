-- =============================================================================
-- HMS Community | Flyway migration V8
-- US-17.1 (#116/#119): muayene notu ve tanı.
--
-- US-15 (#106/#108, muayene akışı) BAĞIMLILIĞI: muayene notu bir muayeneye bağlanmak zorunda
-- olduğundan, henüz birleşmemiş US-15 için gereken en küçük tablo (encounters) EK olarak
-- burada tanımlanır. Muayeneyi başlatan/tamamlayan uç noktalar bu migration'ın kapsamı
-- DEĞİLDİR ve US-15'e aittir. US-15'in uyması gereken sözleşme:
--   * başlatma: appointments.status -> IN_EXAMINATION ve encounters satırı AYNI işlemde;
--   * tamamlama: appointments.status -> COMPLETED ve encounters.status -> COMPLETED AYNI işlemde;
--   * kilit sırası: önce appointments, sonra encounters (muayene notu da bu sırayla kilitler).
-- Veri politikası: bu migration muayene, tıbbi not veya ICD-10 kodu EKLEMEZ. Onaylı ICD-10 alt
-- kümesi #117'ye aittir (yerel demo alt kümesi db/seed konumundadır).
-- =============================================================================

SELECT set_config('hms.trusted_op', 'migration', false);

INSERT INTO hms_error_codes (sqlstate, name, http_status, message_tr, message_en, story) VALUES
('HB005', 'ENCOUNTER_STATE_CONFLICT', 409,
 'Muayenenin veya randevunun durumu bu işleme izin vermiyor.',
 'The encounter or appointment status does not allow this operation.', 'US-15, US-17.1');

INSERT INTO audit_entity_types (id, code, table_name, description_tr) VALUES
(15, 'ENCOUNTER',     'encounters',     'Muayene'),
(16, 'CLINICAL_NOTE', 'clinical_notes', 'Muayene notu ve tanı');

-- -----------------------------------------------------------------------------
-- 1. Muayene (US-15 önkoşulu)
-- -----------------------------------------------------------------------------
-- Bileşik yabancı anahtar: muayenenin hastası ve doktoru, randevununkinden farklı olamaz.
CREATE TABLE encounters (
    id             uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
    appointment_id uuid        NOT NULL,
    patient_id     uuid        NOT NULL,
    physician_id   uuid        NOT NULL,
    status         text        NOT NULL DEFAULT 'IN_EXAMINATION',
    started_at     timestamptz NOT NULL DEFAULT now(),
    completed_at   timestamptz,
    created_at     timestamptz NOT NULL DEFAULT now(),
    updated_at     timestamptz NOT NULL DEFAULT now(),
    version        bigint      NOT NULL DEFAULT 0,
    CONSTRAINT uq_encounters_appointment UNIQUE (appointment_id),
    -- Muayene notunun aynı hastaya bağlanmasını yabancı anahtarla zorunlu kılmak için.
    CONSTRAINT uq_encounters_identity UNIQUE (id, patient_id),
    CONSTRAINT fk_encounters_appointment FOREIGN KEY (appointment_id, patient_id, physician_id)
        REFERENCES appointments (id, patient_id, physician_id) ON DELETE CASCADE,
    CONSTRAINT ck_encounters_status CHECK (status IN ('IN_EXAMINATION', 'COMPLETED')),
    CONSTRAINT ck_encounters_completed CHECK ((status = 'COMPLETED') = (completed_at IS NOT NULL))
);
CREATE INDEX idx_encounters_patient ON encounters (patient_id, started_at);

-- Ekleme: yalnızca randevunun doktoru, SCHEDULED veya IN_EXAMINATION randevu için (iptal edilmiş ya da
-- tamamlanmış randevu için muayene açılamaz). Güncelleme: yalnızca IN_EXAMINATION -> COMPLETED.
CREATE FUNCTION encounters_guard() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path = public, pg_temp
AS $$
DECLARE
    v_untrusted   boolean := hms_trusted_op() = '';
    v_appointment text;
BEGIN
    IF TG_OP = 'DELETE' THEN
        IF v_untrusted THEN
            PERFORM hms_require_permission('PATIENT_DELETE');
        END IF;
        PERFORM hms_require_delete_reason(TG_TABLE_NAME);
        RETURN OLD;
    END IF;

    IF v_untrusted THEN
        PERFORM hms_require_permission('ENCOUNTER_MANAGE');
        PERFORM hms_require_assigned_physician(NEW.physician_id);
    END IF;
    IF TG_OP = 'INSERT' THEN
        SELECT a.status INTO v_appointment FROM appointments a WHERE a.id = NEW.appointment_id FOR SHARE;
        IF NEW.status <> 'IN_EXAMINATION' OR v_appointment NOT IN ('SCHEDULED', 'IN_EXAMINATION') THEN
            RAISE EXCEPTION USING ERRCODE = 'HB005', MESSAGE = 'ENCOUNTER_STATE_CONFLICT: the appointment cannot be examined';
        END IF;
    ELSIF OLD.status <> 'IN_EXAMINATION'
       OR (NEW.id, NEW.appointment_id, NEW.patient_id, NEW.physician_id, NEW.started_at)
          IS DISTINCT FROM (OLD.id, OLD.appointment_id, OLD.patient_id, OLD.physician_id, OLD.started_at) THEN
        RAISE EXCEPTION USING ERRCODE = 'HB005', MESSAGE = 'ENCOUNTER_STATE_CONFLICT: only an active encounter can be completed';
    END IF;
    RETURN NEW;
END
$$;

CREATE TRIGGER trg_10_encounters_guard BEFORE INSERT OR UPDATE OR DELETE ON encounters
    FOR EACH ROW EXECUTE FUNCTION encounters_guard();
CREATE TRIGGER trg_40_encounters_touch BEFORE INSERT OR UPDATE ON encounters
    FOR EACH ROW EXECUTE FUNCTION hms_touch();
CREATE TRIGGER trg_90_encounters_audit AFTER INSERT OR UPDATE OR DELETE ON encounters
    FOR EACH ROW EXECUTE FUNCTION audit_row_change('ENCOUNTER', 'id', 'created_at,updated_at,version');

-- -----------------------------------------------------------------------------
-- 2. ICD-10 alt kümesi (katalog; uygulama yalnızca okur)
-- -----------------------------------------------------------------------------
CREATE TABLE icd10_codes (
    code      text    PRIMARY KEY,
    title     text    NOT NULL,
    is_active boolean NOT NULL DEFAULT true,
    CONSTRAINT ck_icd10_codes_code CHECK (code ~ '^[A-Z][0-9][0-9A-Z](\.[0-9A-Z]{1,4})?$'),
    CONSTRAINT ck_icd10_codes_title CHECK (btrim(title) <> '' AND char_length(title) <= 300)
);

-- -----------------------------------------------------------------------------
-- 3. Muayene notu ve tanı
-- -----------------------------------------------------------------------------
CREATE TABLE clinical_notes (
    encounter_id uuid        PRIMARY KEY,
    patient_id   uuid        NOT NULL,
    complaint    text        NOT NULL,
    findings     text        NOT NULL,
    diagnosis    text        NOT NULL,
    icd10_code   text        REFERENCES icd10_codes (code),
    created_at   timestamptz NOT NULL DEFAULT now(),
    updated_at   timestamptz NOT NULL DEFAULT now(),
    version      bigint      NOT NULL DEFAULT 0,
    CONSTRAINT fk_clinical_notes_encounter FOREIGN KEY (encounter_id, patient_id)
        REFERENCES encounters (id, patient_id) ON DELETE CASCADE,
    CONSTRAINT ck_clinical_notes_complaint CHECK (btrim(complaint) <> '' AND char_length(complaint) <= 2000),
    CONSTRAINT ck_clinical_notes_findings  CHECK (btrim(findings) <> '' AND char_length(findings) <= 4000),
    CONSTRAINT ck_clinical_notes_diagnosis CHECK (btrim(diagnosis) <> '' AND char_length(diagnosis) <= 1000)
);
CREATE INDEX idx_clinical_notes_patient ON clinical_notes (patient_id, created_at);

INSERT INTO field_rules (table_name, column_name, api_field, data_type, label_tr, label_en, required,
                         max_length, pattern, allowed_values, min_value, max_value, unique_mode, immutable, sort_order) VALUES
('clinical_notes', 'complaint',  'complaint', 'text', 'Şikâyet', 'Complaint', true,  2000, NULL, NULL, NULL, NULL, NULL, false, 1),
('clinical_notes', 'findings',   'findings',  'text', 'Bulgular', 'Findings', true,  4000, NULL, NULL, NULL, NULL, NULL, false, 2),
('clinical_notes', 'diagnosis',  'diagnosis', 'text', 'Tanı', 'Diagnosis',    true,  1000, NULL, NULL, NULL, NULL, NULL, false, 3),
('clinical_notes', 'icd10_code', 'icd10Code', 'text', 'ICD-10 kodu', 'ICD-10 code', false, 8, NULL, NULL, NULL, NULL, NULL, false, 4);

-- Yalnızca muayenenin doktoru ve yalnızca muayene sürerken yazabilir. Randevu ve muayene satırları paylaşımlı
-- kilitlenir: eşzamanlı bir tamamlama notun yazılmasını bekler, tamamlandıktan sonra ise not HC001 alır.
CREATE FUNCTION clinical_notes_guard() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path = public, pg_temp
AS $$
DECLARE
    v_physician   uuid;
    v_appointment text;
    v_encounter   text;
BEGIN
    IF TG_OP = 'DELETE' THEN
        IF hms_trusted_op() = '' THEN
            PERFORM hms_require_permission('PATIENT_DELETE');
        END IF;
        PERFORM hms_require_delete_reason(TG_TABLE_NAME);
        RETURN OLD;
    END IF;

    IF hms_trusted_op() = '' THEN
        PERFORM hms_require_permission('CLINICAL_NOTE_EDIT');
    END IF;
    SELECT a.status, a.physician_id INTO v_appointment, v_physician
      FROM appointments a
     WHERE a.id = (SELECT e.appointment_id FROM encounters e WHERE e.id = NEW.encounter_id)
       FOR SHARE;
    IF NOT FOUND THEN
        RETURN NEW;   -- muayene yok: yabancı anahtar 23503 ile reddeder
    END IF;
    SELECT e.status INTO v_encounter FROM encounters e WHERE e.id = NEW.encounter_id FOR SHARE;
    IF hms_trusted_op() = '' THEN
        PERFORM hms_require_assigned_physician(v_physician);
    END IF;
    IF v_appointment <> 'IN_EXAMINATION' OR v_encounter <> 'IN_EXAMINATION' THEN
        RAISE EXCEPTION USING ERRCODE = 'HC001', MESSAGE = 'RECORD_LOCKED: the examination is not active';
    END IF;
    IF TG_OP = 'UPDATE' AND (NEW.encounter_id, NEW.patient_id) IS DISTINCT FROM (OLD.encounter_id, OLD.patient_id) THEN
        RAISE EXCEPTION USING ERRCODE = 'HC001', MESSAGE = 'RECORD_LOCKED: a note cannot move to another encounter or patient';
    END IF;
    RETURN NEW;
END
$$;

CREATE TRIGGER trg_10_clinical_notes_guard BEFORE INSERT OR UPDATE OR DELETE ON clinical_notes
    FOR EACH ROW EXECUTE FUNCTION clinical_notes_guard();
CREATE TRIGGER trg_30_clinical_notes_validate BEFORE INSERT OR UPDATE ON clinical_notes
    FOR EACH ROW EXECUTE FUNCTION hms_validate_row();
CREATE TRIGGER trg_40_clinical_notes_touch BEFORE INSERT OR UPDATE ON clinical_notes
    FOR EACH ROW EXECUTE FUNCTION hms_touch();
CREATE TRIGGER trg_90_clinical_notes_audit AFTER INSERT OR UPDATE OR DELETE ON clinical_notes
    FOR EACH ROW EXECUTE FUNCTION audit_clinical_change('CLINICAL_NOTE', 'encounter_id');

-- -----------------------------------------------------------------------------
-- 4. İzinler
-- -----------------------------------------------------------------------------
INSERT INTO permissions (id, code, module, story, description_tr, description_en) VALUES
(19, 'CLINICAL_NOTE_EDIT', 'records', 'US-17.1', 'Kendi muayenesine not ve tanı yazma', 'Write notes and diagnoses for own examinations');

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
JOIN permissions p ON p.code = 'CLINICAL_NOTE_EDIT'
WHERE r.code = 'Physician';

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'hms_app') THEN
        -- encounters üzerindeki yazma yetkisi US-15 içindir; FOR SHARE de UPDATE yetkisi gerektirir.
        GRANT SELECT, INSERT, UPDATE ON encounters, clinical_notes TO hms_app;
        GRANT SELECT ON icd10_codes TO hms_app;
    END IF;
END
$$;

SELECT set_config('hms.trusted_op', '', false);
