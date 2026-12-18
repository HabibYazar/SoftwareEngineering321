-- =============================================================================
-- HMS Community | Flyway migration V18
-- US-23 (#173): hastayı boş yatağa yatırma ve taburcu etme. PO kararıyla Final sprintine alındı.
--
-- Model:
--   * admissions  hastanın bir yataktaki yatışı. Yatış açılır (admitted_at); taburcu edilince
--                 discharged_at dolar ve kayıt kapanır. Kapanan kayıt bir daha değiştirilemez.
--   * hospital_beds.occupied (V15) artık yatışlardan beslenir: yatışta true, taburcuda false.
--     US-22 doluluk ekranı ve backend'i (#168) değişmeden doğru sayıyı görür.
--
-- Kurallar (kabul kriterleri):
--   1. Hasta yalnızca boş bir yatağa ve kullanımda olan bir servise yatırılır (aksi halde HB008).
--      Yatış anında yatak dolu olur. Hastanın aynı anda tek aktif yatışı olabilir (HB009).
--   2. Taburcu, tarihi kaydeder ve yatağı yeniden boşaltır. İkinci taburcu HB009 alır.
--   3. Yatış ve taburcu denetim kaydına yazılır (RECORD_CREATE / RECORD_UPDATE, ADMISSION).
--   Yatış ve taburcu zamanı ile işlemi yapan personel veritabanında belirlenir; istemcinin
--   gönderdiği değerlerin yerine geçer.
--
-- Yetkiler (PO kararı, #173): Hekim ve Yönetici yatırır/taburcu eder (ADMISSION_MANAGE);
-- Hemşire ve Resepsiyonist yalnızca görür (ADMISSION_VIEW).
--
-- Eşzamanlılık: yatak satırı kilitlenir; ayrıca yatak başına ve hasta başına tek aktif yatışı
-- kısmi UNIQUE indeksler garanti eder (23505).
--
-- Kapsam dışı: servisler arası transfer ve yatış notu/teşhisi. Bu migration hasta, personel,
-- servis, yatak veya yatış satırı EKLEMEZ.
-- =============================================================================

SELECT set_config('hms.trusted_op', 'migration', false);

INSERT INTO hms_error_codes (sqlstate, name, http_status, message_tr, message_en, story) VALUES
('HB008', 'BED_NOT_AVAILABLE', 409,
 'Bu yatak dolu veya servisi kullanımda değil.',
 'The bed is occupied or its ward is not in use.', 'US-23'),
('HB009', 'ADMISSION_STATE_CONFLICT', 409,
 'Hasta zaten yatıyor ya da bu yatış taburcu ile kapanmış.',
 'The patient is already admitted, or this admission has already ended with a discharge.', 'US-23');

INSERT INTO audit_entity_types (id, code, table_name, description_tr) VALUES
(20, 'ADMISSION', 'admissions', 'Hasta yatışı ve taburcusu');

-- -----------------------------------------------------------------------------
-- 1. Yatışlar
-- -----------------------------------------------------------------------------
-- Hasta tamamen silinirse yatışları da silinir. Yatış geçmişi olan yatak veya personel silinemez (23503).
CREATE TABLE admissions (
    id            uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
    patient_id    uuid        NOT NULL REFERENCES patients (id) ON DELETE CASCADE,
    bed_id        uuid        NOT NULL REFERENCES hospital_beds (id),
    admitted_at   timestamptz NOT NULL DEFAULT now(),
    admitted_by   uuid        NOT NULL REFERENCES staff_members (id),
    discharged_at timestamptz,
    discharged_by uuid        REFERENCES staff_members (id),
    created_at    timestamptz NOT NULL DEFAULT now(),
    updated_at    timestamptz NOT NULL DEFAULT now(),
    version       bigint      NOT NULL DEFAULT 0,
    CONSTRAINT ck_admissions_discharge CHECK ((discharged_at IS NULL) = (discharged_by IS NULL)),
    CONSTRAINT ck_admissions_dates     CHECK (discharged_at >= admitted_at)
);
CREATE UNIQUE INDEX uq_admissions_active_bed     ON admissions (bed_id)     WHERE discharged_at IS NULL;
CREATE UNIQUE INDEX uq_admissions_active_patient ON admissions (patient_id) WHERE discharged_at IS NULL;
CREATE INDEX idx_admissions_patient ON admissions (patient_id, admitted_at);
CREATE INDEX idx_admissions_bed     ON admissions (bed_id, admitted_at);

INSERT INTO field_rules (table_name, column_name, api_field, data_type, label_tr, label_en, required,
                         max_length, pattern, allowed_values, min_value, max_value, unique_mode, immutable, sort_order) VALUES
('admissions', 'patient_id', 'patientId', 'uuid', 'Hasta', 'Patient', true, NULL, NULL, NULL, NULL, NULL, NULL, false, 1),
('admissions', 'bed_id',     'bedId',     'uuid', 'Yatak', 'Bed',     true, NULL, NULL, NULL, NULL, NULL, NULL, false, 2);

-- -----------------------------------------------------------------------------
-- 2. Kurallar
-- -----------------------------------------------------------------------------
-- Yetki ve durum: yatış/taburcu ADMISSION_MANAGE ister. Yatış taburcu edilmiş olarak başlayamaz;
-- kapanmış yatış değiştirilemez (HB009); yatış başka hastaya veya yatağa taşınamaz (HC001).
-- Silme yalnızca hastanın gerekçeli tam silinmesiyle (PATIENT_DELETE) olur.
CREATE FUNCTION admissions_guard() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path = public, pg_temp
AS $$
DECLARE
    v_untrusted boolean := hms_trusted_op() = '';
BEGIN
    IF TG_OP = 'DELETE' THEN
        IF v_untrusted THEN
            PERFORM hms_require_permission('PATIENT_DELETE');
        END IF;
        PERFORM hms_require_delete_reason(TG_TABLE_NAME);
        RETURN OLD;
    END IF;

    IF v_untrusted THEN
        PERFORM hms_require_permission('ADMISSION_MANAGE');
    END IF;

    IF TG_OP = 'UPDATE' THEN
        IF OLD.discharged_at IS NOT NULL THEN
            RAISE EXCEPTION USING ERRCODE = 'HB009', MESSAGE = 'ADMISSION_STATE_CONFLICT: the patient has already been discharged';
        END IF;
        IF (NEW.id, NEW.patient_id, NEW.bed_id, NEW.admitted_at, NEW.admitted_by, NEW.created_at)
           IS DISTINCT FROM (OLD.id, OLD.patient_id, OLD.bed_id, OLD.admitted_at, OLD.admitted_by, OLD.created_at) THEN
            RAISE EXCEPTION USING ERRCODE = 'HC001', MESSAGE = 'RECORD_LOCKED: an admission cannot move to another patient or bed';
        END IF;
        RETURN NEW;
    END IF;

    IF NEW.discharged_at IS NOT NULL OR NEW.discharged_by IS NOT NULL THEN
        RAISE EXCEPTION USING ERRCODE = 'HB009', MESSAGE = 'ADMISSION_STATE_CONFLICT: a new admission starts without a discharge';
    END IF;
    RETURN NEW;
END
$$;

-- Yatış: yatak satırı kilitlenir (aynı yatağa eşzamanlı yatışlar sıraya girer), yatak boş ve servisi
-- kullanımda olmalıdır; hastanın açık yatışı olmamalıdır. Taburcu: zaman ve personel burada yazılır.
-- Uygulama rolünün yataklar üzerinde yazma/kilit yetkisi olmadığından fonksiyon sahibinin yetkisiyle çalışır.
CREATE FUNCTION admissions_rules() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path = public, pg_temp
AS $$
DECLARE
    v_untrusted   boolean := hms_trusted_op() = '';
    v_occupied    boolean;
    v_ward_active boolean;
BEGIN
    IF TG_OP = 'INSERT' THEN
        IF v_untrusted THEN
            NEW.admitted_at := now();
            NEW.admitted_by := hms_actor_staff_member_id();
        END IF;
        SELECT b.occupied, w.is_active INTO v_occupied, v_ward_active
          FROM hospital_beds b
          JOIN hospital_wards w ON w.id = b.ward_id
         WHERE b.id = NEW.bed_id
           FOR UPDATE OF b;
        IF NOT FOUND THEN
            RETURN NEW;   -- yatak yok veya verilmemiş: yabancı anahtar (23503) ya da HV001 reddeder
        END IF;
        IF v_occupied OR NOT v_ward_active THEN
            RAISE EXCEPTION USING ERRCODE = 'HB008', MESSAGE = 'BED_NOT_AVAILABLE: the bed is occupied or its ward is not in use';
        END IF;
        IF EXISTS (SELECT 1 FROM admissions a WHERE a.patient_id = NEW.patient_id AND a.discharged_at IS NULL) THEN
            RAISE EXCEPTION USING ERRCODE = 'HB009', MESSAGE = 'ADMISSION_STATE_CONFLICT: the patient is already admitted';
        END IF;
        RETURN NEW;
    END IF;

    IF OLD.discharged_at IS NULL AND NEW.discharged_at IS NOT NULL AND v_untrusted THEN
        NEW.discharged_at := now();
        NEW.discharged_by := hms_actor_staff_member_id();
    END IF;
    RETURN NEW;
END
$$;

-- Yatak doluluğu yatışı izler: yatışta dolu, taburcuda veya açık yatış silinince boş.
CREATE FUNCTION admissions_bed_occupancy() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path = public, pg_temp
AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        UPDATE hospital_beds SET occupied = true WHERE id = NEW.bed_id;
    ELSIF TG_OP = 'UPDATE' AND OLD.discharged_at IS NULL AND NEW.discharged_at IS NOT NULL THEN
        UPDATE hospital_beds SET occupied = false WHERE id = NEW.bed_id;
    ELSIF TG_OP = 'DELETE' AND OLD.discharged_at IS NULL THEN
        UPDATE hospital_beds SET occupied = false WHERE id = OLD.bed_id;
    END IF;
    RETURN NULL;
END
$$;

CREATE TRIGGER trg_10_admissions_guard BEFORE INSERT OR UPDATE OR DELETE ON admissions
    FOR EACH ROW EXECUTE FUNCTION admissions_guard();
CREATE TRIGGER trg_20_admissions_rules BEFORE INSERT OR UPDATE ON admissions
    FOR EACH ROW EXECUTE FUNCTION admissions_rules();
CREATE TRIGGER trg_30_admissions_validate BEFORE INSERT OR UPDATE ON admissions
    FOR EACH ROW EXECUTE FUNCTION hms_validate_row();
CREATE TRIGGER trg_40_admissions_touch BEFORE INSERT OR UPDATE ON admissions
    FOR EACH ROW EXECUTE FUNCTION hms_touch();
CREATE TRIGGER trg_50_admissions_bed_occupancy AFTER INSERT OR UPDATE OR DELETE ON admissions
    FOR EACH ROW EXECUTE FUNCTION admissions_bed_occupancy();
-- Denetim kaydı alan adlarını ve hasta kimliğini tutar (V7).
CREATE TRIGGER trg_90_admissions_audit AFTER INSERT OR UPDATE OR DELETE ON admissions
    FOR EACH ROW EXECUTE FUNCTION audit_clinical_change('ADMISSION', 'id');

-- -----------------------------------------------------------------------------
-- 3. İzinler. Administrator V1 kuralıyla hepsini otomatik alır.
-- -----------------------------------------------------------------------------
INSERT INTO permissions (id, code, module, story, description_tr, description_en) VALUES
(26, 'ADMISSION_VIEW',   'inpatient', 'US-23',
 'Yatışları ve taburcuları görüntüleme', 'View admissions and discharges'),
(27, 'ADMISSION_MANAGE', 'inpatient', 'US-23',
 'Hastayı boş yatağa yatırma ve taburcu etme', 'Admit patients to free beds and discharge them');

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
JOIN permissions p
  ON (r.code = 'Physician' AND p.code IN ('ADMISSION_VIEW', 'ADMISSION_MANAGE'))
  OR (r.code IN ('Nurse', 'Receptionist') AND p.code = 'ADMISSION_VIEW');

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'hms_app') THEN
        -- Silme yalnızca hastanın tam silinmesiyle (zincirleme) olur: DELETE yetkisi verilmez.
        GRANT SELECT, INSERT, UPDATE ON admissions TO hms_app;
    END IF;
END
$$;

SELECT set_config('hms.trusted_op', '', false);
