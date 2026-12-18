-- =============================================================================
-- HMS Community | Flyway migration V16
-- #146: laboratuvar veri modeli. US-19 (#144) test isteme, US-20 (#151) sonuç girme,
-- US-21 (#158) sonuçları görme.
--
-- Model:
--   * lab_tests     onaylı test kataloğu (kod, ad, birim, referans aralığı). Uygulama yalnızca
--                   okur; katalog yalnızca yeni bir migration ile değişir (V10'daki ICD-10 gibi).
--   * lab_requests  muayeneye bağlı test isteği ve sonucu. Bir istek REQUESTED olarak açılır;
--                   sonuç girilince COMPLETED olur. Birim, referans aralığı ve işaret (LOW/NORMAL/
--                   HIGH) sonuç girildiği anda katalogdan kopyalanır ve hesaplanır; istemcinin
--                   gönderdiği değerler dikkate alınmaz.
--
-- Kurallar:
--   * istek: LAB_REQUEST_CREATE, yalnızca muayenenin doktoru, yalnızca randevu ve muayene
--     IN_EXAMINATION iken (aksi halde HB005). Aynı muayenede aynı test bekleyen bir istek
--     varken tekrar istenemez (23505).
--   * sonuç: LAB_RESULT_ENTER, yalnızca REQUESTED istek için (aksi halde HB007). Muayene
--     tamamlandıktan sonra da girilebilir. Girilen sonuç değiştirilemez.
--   * referans aralığı kapalıdır: sınıra eşit değer NORMAL'dir.
--   * silme yalnızca hastanın gerekçeli tam silinmesiyle (PATIENT_DELETE) olur.
--
-- Veri politikası: bu migration hasta, personel veya istek satırı EKLEMEZ. Katalogdaki aralıklar
-- yetişkinler için genel demo değerleridir; yaş/cinsiyete göre aralık bu dönemin kapsamı dışındadır.
-- =============================================================================

SELECT set_config('hms.trusted_op', 'migration', false);

INSERT INTO hms_error_codes (sqlstate, name, http_status, message_tr, message_en, story) VALUES
('HB007', 'LAB_REQUEST_STATE_CONFLICT', 409,
 'Laboratuvar isteğinin durumu bu işleme izin vermiyor.',
 'The laboratory request status does not allow this operation.', 'US-19, US-20');

-- HB005 artık aktif olmayan muayeneye test istenmesini de karşılar.
UPDATE hms_error_codes SET story = 'US-15, US-17.1, US-19' WHERE sqlstate = 'HB005';

INSERT INTO audit_entity_types (id, code, table_name, description_tr) VALUES
(19, 'LAB_REQUEST', 'lab_requests', 'Laboratuvar isteği ve sonucu');

-- -----------------------------------------------------------------------------
-- 1. Test kataloğu (US-19: testler önceden tanımlı katalogdan seçilir)
-- -----------------------------------------------------------------------------
CREATE TABLE lab_tests (
    code           text     PRIMARY KEY,
    name_tr        text     NOT NULL,
    name_en        text     NOT NULL,
    unit           text     NOT NULL,
    reference_low  numeric  NOT NULL,
    reference_high numeric  NOT NULL,
    sort_order     smallint NOT NULL,
    CONSTRAINT ck_lab_tests_code  CHECK (code ~ '^[A-Z][A-Z0-9]{0,19}$'),
    CONSTRAINT ck_lab_tests_names CHECK (btrim(name_tr) <> '' AND char_length(name_tr) <= 100
                                         AND btrim(name_en) <> '' AND char_length(name_en) <= 100),
    CONSTRAINT ck_lab_tests_unit  CHECK (btrim(unit) <> '' AND char_length(unit) <= 20),
    CONSTRAINT ck_lab_tests_range CHECK (reference_low >= 0 AND reference_low < reference_high)
);

INSERT INTO lab_tests (code, name_tr, name_en, unit, reference_low, reference_high, sort_order) VALUES
('WBC',   'Lökosit (WBC)',           'White blood cells (WBC)',             '10^3/µL', 4.0,  10.0,  1),
('HGB',   'Hemoglobin',              'Hemoglobin',                          'g/dL',    12.0, 17.5,  2),
('PLT',   'Trombosit',               'Platelets',                           '10^3/µL', 150,  400,   3),
('GLU',   'Açlık kan şekeri',        'Fasting glucose',                     'mg/dL',   70,   99,    4),
('HBA1C', 'HbA1c',                   'HbA1c',                               '%',       4.0,  5.6,   5),
('UREA',  'Üre',                     'Urea',                                'mg/dL',   17,   43,    6),
('CREA',  'Kreatinin',               'Creatinine',                          'mg/dL',   0.6,  1.2,   7),
('ALT',   'ALT',                     'Alanine aminotransferase (ALT)',      'U/L',     0,    40,    8),
('AST',   'AST',                     'Aspartate aminotransferase (AST)',    'U/L',     0,    40,    9),
('NA',    'Sodyum',                  'Sodium',                              'mmol/L',  136,  145,   10),
('K',     'Potasyum',                'Potassium',                           'mmol/L',  3.5,  5.1,   11),
('CA',    'Kalsiyum',                'Calcium',                             'mg/dL',   8.6,  10.2,  12),
('CHOL',  'Total kolesterol',        'Total cholesterol',                   'mg/dL',   0,    200,   13),
('TG',    'Trigliserid',             'Triglycerides',                       'mg/dL',   0,    150,   14),
('TSH',   'TSH',                     'Thyroid-stimulating hormone (TSH)',   'mIU/L',   0.27, 4.2,   15),
('CRP',   'C-reaktif protein (CRP)', 'C-reactive protein (CRP)',            'mg/L',    0,    5,     16);

-- -----------------------------------------------------------------------------
-- 2. İstekler ve sonuçlar
-- -----------------------------------------------------------------------------
-- Bileşik yabancı anahtar: istek, muayenenin hastasından başka bir hastaya bağlanamaz. Muayene
-- (hasta tamamen silinince) silinirse istekleri de silinir; sonuç girmiş personel silinemez (23503).
CREATE TABLE lab_requests (
    id             uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
    encounter_id   uuid        NOT NULL,
    patient_id     uuid        NOT NULL,
    test_code      text        NOT NULL REFERENCES lab_tests (code),
    status         text        NOT NULL DEFAULT 'REQUESTED',
    result_value   numeric,
    result_note    text,
    result_flag    text,
    unit           text,                              -- sonuç girildiğinde katalogdan kopyalanır
    reference_low  numeric,
    reference_high numeric,
    resulted_by    uuid        REFERENCES staff_members (id),
    completed_at   timestamptz,
    created_at     timestamptz NOT NULL DEFAULT now(),   -- istek zamanı
    updated_at     timestamptz NOT NULL DEFAULT now(),
    version        bigint      NOT NULL DEFAULT 0,
    CONSTRAINT fk_lab_requests_encounter FOREIGN KEY (encounter_id, patient_id)
        REFERENCES encounters (id, patient_id) ON DELETE CASCADE,
    CONSTRAINT ck_lab_requests_status CHECK (status IN ('REQUESTED', 'COMPLETED')),
    CONSTRAINT ck_lab_requests_result CHECK (CASE status
        WHEN 'REQUESTED' THEN num_nonnulls(result_value, result_note, result_flag, unit, reference_low,
                                           reference_high, resulted_by, completed_at) = 0
        ELSE num_nonnulls(result_value, result_flag, unit, reference_low, reference_high, resulted_by, completed_at) = 7
    END),
    CONSTRAINT ck_lab_requests_value CHECK (result_value >= 0 AND result_value < 1000000 AND scale(result_value) <= 4),
    CONSTRAINT ck_lab_requests_note  CHECK (btrim(result_note) <> '' AND char_length(result_note) <= 500),
    CONSTRAINT ck_lab_requests_flag  CHECK (result_flag IN ('LOW', 'NORMAL', 'HIGH'))
);
CREATE UNIQUE INDEX uq_lab_requests_pending_test ON lab_requests (encounter_id, test_code) WHERE status = 'REQUESTED';
CREATE INDEX idx_lab_requests_encounter ON lab_requests (encounter_id, created_at);
CREATE INDEX idx_lab_requests_worklist  ON lab_requests (created_at) WHERE status = 'REQUESTED';
CREATE INDEX idx_lab_requests_patient   ON lab_requests (patient_id, created_at);

INSERT INTO field_rules (table_name, column_name, api_field, data_type, label_tr, label_en, required,
                         max_length, pattern, allowed_values, min_value, max_value, unique_mode, immutable, sort_order) VALUES
('lab_requests', 'test_code',    'testCode',    'text',    'Test',         'Test',         true,  20,   NULL, NULL, NULL, NULL, NULL, false, 1),
('lab_requests', 'result_value', 'resultValue', 'numeric', 'Sonuç değeri', 'Result value', false, NULL, NULL, NULL, NULL, NULL, NULL, false, 2),
('lab_requests', 'result_note',  'resultNote',  'text',    'Sonuç notu',   'Result note',  false, 500,  NULL, NULL, NULL, NULL, NULL, false, 3);

-- -----------------------------------------------------------------------------
-- 3. Kurallar
-- -----------------------------------------------------------------------------
-- Ekleme: yalnızca muayenenin doktoru ve yalnızca muayene sürerken. Randevu ve muayene satırları
-- paylaşımlı kilitlenir (V8 clinical_notes ile aynı sıra): eşzamanlı bir tamamlama isteğin yazılmasını
-- bekler, tamamlandıktan sonra ise istek HB005 alır.
-- Güncelleme: yalnızca sonuç girişi (REQUESTED -> COMPLETED); istek başka muayeneye, hastaya veya
-- teste taşınamaz.
CREATE FUNCTION lab_requests_guard() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path = public, pg_temp
AS $$
DECLARE
    v_untrusted   boolean := hms_trusted_op() = '';
    v_physician   uuid;
    v_appointment text;
    v_encounter   text;
BEGIN
    IF TG_OP = 'DELETE' THEN
        IF v_untrusted THEN
            PERFORM hms_require_permission('PATIENT_DELETE');
        END IF;
        PERFORM hms_require_delete_reason(TG_TABLE_NAME);
        RETURN OLD;
    END IF;

    IF TG_OP = 'UPDATE' THEN
        IF v_untrusted THEN
            PERFORM hms_require_permission('LAB_RESULT_ENTER');
        END IF;
        IF OLD.status <> 'REQUESTED' THEN
            RAISE EXCEPTION USING ERRCODE = 'HB007', MESSAGE = 'LAB_REQUEST_STATE_CONFLICT: the result has already been entered';
        END IF;
        IF (NEW.id, NEW.encounter_id, NEW.patient_id, NEW.test_code, NEW.created_at)
           IS DISTINCT FROM (OLD.id, OLD.encounter_id, OLD.patient_id, OLD.test_code, OLD.created_at) THEN
            RAISE EXCEPTION USING ERRCODE = 'HC001', MESSAGE = 'RECORD_LOCKED: a request cannot move to another examination, patient or test';
        END IF;
        RETURN NEW;
    END IF;

    IF v_untrusted THEN
        PERFORM hms_require_permission('LAB_REQUEST_CREATE');
    END IF;
    SELECT a.status, a.physician_id INTO v_appointment, v_physician
      FROM appointments a
     WHERE a.id = (SELECT e.appointment_id FROM encounters e WHERE e.id = NEW.encounter_id)
       FOR SHARE;
    IF NOT FOUND THEN
        RETURN NEW;   -- muayene yok: yabancı anahtar 23503 ile reddeder
    END IF;
    SELECT e.status INTO v_encounter FROM encounters e WHERE e.id = NEW.encounter_id FOR SHARE;
    IF v_untrusted THEN
        PERFORM hms_require_assigned_physician(v_physician);
    END IF;
    IF v_appointment <> 'IN_EXAMINATION' OR v_encounter <> 'IN_EXAMINATION' THEN
        RAISE EXCEPTION USING ERRCODE = 'HB005',
            MESSAGE = 'ENCOUNTER_STATE_CONFLICT: laboratory tests can only be requested during an active examination';
    END IF;
    IF NEW.status <> 'REQUESTED'
       OR num_nonnulls(NEW.result_value, NEW.result_note, NEW.result_flag, NEW.unit, NEW.reference_low,
                       NEW.reference_high, NEW.resulted_by, NEW.completed_at) > 0 THEN
        RAISE EXCEPTION USING ERRCODE = 'HB007', MESSAGE = 'LAB_REQUEST_STATE_CONFLICT: a new request starts as REQUESTED without a result';
    END IF;
    RETURN NEW;
END
$$;

-- Sonuç girişi: değer zorunludur (HV001). Durum, zaman, giren personel, birim, aralık ve işaret
-- burada belirlenir; istemcinin bu alanlara yazdığı değerlerin yerine geçer.
CREATE FUNCTION lab_requests_complete() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path = public, pg_temp
AS $$
BEGIN
    IF NEW.result_value IS NULL THEN
        PERFORM hms_raise_validation(TG_TABLE_NAME, (
            SELECT jsonb_build_array(jsonb_build_object(
                       'field',     f.api_field,
                       'column',    f.column_name,
                       'dataType',  f.data_type,
                       'error',     e.code,
                       'message',   format(e.message_tr, f.label_tr),
                       'messageEn', format(e.message_en, f.label_en)))
              FROM field_rules f
              JOIN validation_error_codes e ON e.code = 'REQUIRED'
             WHERE f.table_name = TG_TABLE_NAME AND f.column_name = 'result_value'));
    END IF;
    SELECT t.unit, t.reference_low, t.reference_high
      INTO NEW.unit, NEW.reference_low, NEW.reference_high
      FROM lab_tests t
     WHERE t.code = NEW.test_code;
    NEW.result_flag := CASE WHEN NEW.result_value < NEW.reference_low  THEN 'LOW'
                            WHEN NEW.result_value > NEW.reference_high THEN 'HIGH'
                            ELSE 'NORMAL' END;
    NEW.status       := 'COMPLETED';
    NEW.completed_at := now();
    IF hms_trusted_op() = '' THEN
        NEW.resulted_by := hms_actor_staff_member_id();
    END IF;
    RETURN NEW;
END
$$;

CREATE TRIGGER trg_10_lab_requests_guard BEFORE INSERT OR UPDATE OR DELETE ON lab_requests
    FOR EACH ROW EXECUTE FUNCTION lab_requests_guard();
CREATE TRIGGER trg_20_lab_requests_complete BEFORE UPDATE ON lab_requests
    FOR EACH ROW EXECUTE FUNCTION lab_requests_complete();
CREATE TRIGGER trg_30_lab_requests_validate BEFORE INSERT OR UPDATE ON lab_requests
    FOR EACH ROW EXECUTE FUNCTION hms_validate_row();
CREATE TRIGGER trg_40_lab_requests_touch BEFORE INSERT OR UPDATE ON lab_requests
    FOR EACH ROW EXECUTE FUNCTION hms_touch();
-- Sonuç değeri ve not denetim kaydına kopyalanmaz; yalnızca alan adları ve hasta kimliği tutulur (V7).
CREATE TRIGGER trg_90_lab_requests_audit AFTER INSERT OR UPDATE OR DELETE ON lab_requests
    FOR EACH ROW EXECUTE FUNCTION audit_clinical_change('LAB_REQUEST', 'id');

-- -----------------------------------------------------------------------------
-- 4. İzinler. Administrator V1 kuralıyla hepsini otomatik alır.
-- -----------------------------------------------------------------------------
INSERT INTO permissions (id, code, module, story, description_tr, description_en) VALUES
(22, 'LAB_REQUEST_CREATE', 'laboratory', 'US-19',
 'Muayene sırasında katalogdan laboratuvar testi isteme', 'Request catalog laboratory tests during an examination'),
(23, 'LAB_WORKLIST_VIEW',  'laboratory', 'US-20',
 'Bekleyen laboratuvar isteklerini hasta ve test adıyla görme', 'View pending laboratory requests with patient and test name'),
(24, 'LAB_RESULT_ENTER',   'laboratory', 'US-20',
 'Laboratuvar sonucu girme', 'Enter laboratory results'),
(25, 'LAB_RESULT_VIEW',    'laboratory', 'US-19, US-21',
 'Muayenenin laboratuvar istek ve sonuçlarını görme', 'View laboratory requests and results of an examination');

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
JOIN permissions p
  ON (r.code = 'Physician'     AND p.code IN ('LAB_REQUEST_CREATE', 'LAB_RESULT_VIEW'))
  OR (r.code = 'LabTechnician' AND p.code IN ('LAB_WORKLIST_VIEW', 'LAB_RESULT_ENTER'));

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'hms_app') THEN
        GRANT SELECT ON lab_tests TO hms_app;
        -- Silme yalnızca hastanın tam silinmesiyle (zincirleme) olur: DELETE yetkisi verilmez.
        GRANT SELECT, INSERT, UPDATE ON lab_requests TO hms_app;
    END IF;
END
$$;

SELECT set_config('hms.trusted_op', '', false);
