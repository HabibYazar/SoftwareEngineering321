-- =============================================================================
-- HMS Community | Flyway migration V19
-- US-24: servis, yatak ve yatak durumu yönetimi. PO kararı (18 Aralık 2026), Habib'in isteği.
-- US-22 (doluluk) ve US-23 (yatış/taburcu) üzerine kurulur.
--
-- Yatak durumu (hospital_beds.status):
--   AVAILABLE       müsait: yalnızca bu durumdaki yatağa hasta yatırılır (aksi halde HB008).
--   OCCUPIED        dolu: yalnızca yatışla gelir, yalnızca taburcuyla kalkar.
--   CLEANING        temizlik bekliyor: taburcu edilen yatak bu duruma geçer.
--   OUT_OF_SERVICE  kullanım dışı (bakım, arıza): gerekçe zorunludur.
--   hospital_beds.occupied (V15) korunur ve her zaman status = 'OCCUPIED' ile aynıdır; US-22
--   backend'i (#168) değişmeden çalışır.
--
-- Yetkiler (Administrator V1 kuralıyla hepsini otomatik alır):
--   WARD_MANAGE            servis ve yatak ekleme, ad değiştirme, servisi açma/kapatma,
--                          boş yatağı silme: yalnızca Yönetici.
--   BED_STATUS_MANAGE      boş yatağın durumunu değiştirme (müsait, temizlik, kullanım dışı):
--                          Hemşire ve Yönetici.
--   BED_CLEANING_COMPLETE  temizlenen yatağı müsait yapma (CLEANING -> AVAILABLE): Temizlik
--                          personeli. Hemşire ve Yönetici bunu BED_STATUS_MANAGE ile de yapar.
--   ADMISSION_MANAGE       Hemşire de hastayı yatırır ve taburcu eder (15 Aralık kararını genişletir).
--
-- Kurallar (HB010 BED_STATUS_CONFLICT):
--   * Hiçbir rol yatağı elle "dolu" yapamaz; hastası yatan yatağın durumu değişmez, başka servise
--     taşınamaz ve silinemez. Önce taburcu gerekir.
--   * Açık yatışı olmadığı halde dolu görünen yatağı (eski veri) Hemşire ve Yönetici düzeltebilir.
--   * İçinde hasta yatan servis kapatılamaz.
--   * Yeni yatak AVAILABLE ya da gerekçeli OUT_OF_SERVICE başlar.
-- Her değişiklik önceki/sonraki değerleriyle denetim kaydına yazılır (HOSPITAL_WARD, HOSPITAL_BED).
--
-- Veri politikası: bu migration servis veya yatak satırı EKLEMEZ. Var olan yataklar dolu ise
-- OCCUPIED, değilse AVAILABLE olur.
-- =============================================================================

SELECT set_config('hms.trusted_op', 'migration', false);

INSERT INTO hms_error_codes (sqlstate, name, http_status, message_tr, message_en, story) VALUES
('HB010', 'BED_STATUS_CONFLICT', 409,
 'Yatağın durumu bu işleme izin vermiyor. Hastası yatan yatak yalnızca taburcuyla boşalır.',
 'The bed status does not allow this operation. A bed with an admitted patient is freed only by discharge.',
 'US-24');

INSERT INTO audit_entity_types (id, code, table_name, description_tr) VALUES
(21, 'HOSPITAL_WARD', 'hospital_wards', 'Servis'),
(22, 'HOSPITAL_BED',  'hospital_beds',  'Yatak ve yatak durumu');

-- -----------------------------------------------------------------------------
-- 1. Yatak durumu
-- -----------------------------------------------------------------------------
ALTER TABLE hospital_beds
    ADD COLUMN status            text        NOT NULL DEFAULT 'AVAILABLE',
    ADD COLUMN status_reason     text,
    ADD COLUMN status_changed_at timestamptz NOT NULL DEFAULT now(),
    ADD COLUMN status_changed_by uuid        REFERENCES staff_members (id) ON DELETE SET NULL,
    ADD COLUMN created_at        timestamptz NOT NULL DEFAULT now(),
    ADD COLUMN updated_at        timestamptz NOT NULL DEFAULT now(),
    ADD COLUMN version           bigint      NOT NULL DEFAULT 0;

UPDATE hospital_beds SET status = CASE WHEN occupied THEN 'OCCUPIED' ELSE 'AVAILABLE' END;

ALTER TABLE hospital_beds
    ADD CONSTRAINT ck_hospital_beds_status CHECK (status IN ('AVAILABLE', 'OCCUPIED', 'CLEANING', 'OUT_OF_SERVICE')),
    ADD CONSTRAINT ck_hospital_beds_occupied CHECK (occupied = (status = 'OCCUPIED')),
    ADD CONSTRAINT ck_hospital_beds_reason CHECK (status <> 'OUT_OF_SERVICE' OR coalesce(btrim(status_reason), '') <> '');
CREATE INDEX idx_hospital_beds_status ON hospital_beds (status);

INSERT INTO field_rules (table_name, column_name, api_field, data_type, label_tr, label_en, required,
                         max_length, pattern, allowed_values, min_value, max_value, unique_mode, immutable, sort_order) VALUES
('hospital_wards', 'name',          'name',         'text', 'Servis adı',               'Ward name',             true,  120, NULL, NULL, NULL, NULL, 'ci', false, 1),
('hospital_beds',  'ward_id',       'wardId',       'uuid', 'Servis',                   'Ward',                  true,  NULL, NULL, NULL, NULL, NULL, NULL, false, 1),
('hospital_beds',  'label',         'label',        'text', 'Yatak adı',                'Bed label',             true,  40,  NULL, NULL, NULL, NULL, NULL, false, 2),
('hospital_beds',  'status',        'status',       'text', 'Yatak durumu',             'Bed status',            true,  NULL, NULL,
 ARRAY['AVAILABLE', 'OCCUPIED', 'CLEANING', 'OUT_OF_SERVICE'], NULL, NULL, NULL, false, 3),
('hospital_beds',  'status_reason', 'statusReason', 'text', 'Durum gerekçesi',          'Status reason',         false, 500, NULL, NULL, NULL, NULL, NULL, false, 4);

-- -----------------------------------------------------------------------------
-- 2. Kurallar
-- -----------------------------------------------------------------------------
CREATE FUNCTION hospital_wards_rules() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path = public, pg_temp
AS $$
BEGIN
    IF OLD.is_active AND NOT NEW.is_active
       AND EXISTS (SELECT 1 FROM hospital_beds b WHERE b.ward_id = NEW.id AND b.status = 'OCCUPIED') THEN
        RAISE EXCEPTION USING ERRCODE = 'HB010', MESSAGE = 'BED_STATUS_CONFLICT: a ward with admitted patients cannot be closed';
    END IF;
    RETURN NEW;
END
$$;

-- Yetki, durum geçişi, gerekçe ve durum zamanı. Yatış tetikleyicisi (V18) güvenilir işlem
-- ('system') olarak çalışır; doluluk yalnızca o yoldan değişir.
CREATE FUNCTION hospital_beds_rules() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path = public, pg_temp
AS $$
DECLARE
    v_untrusted boolean := hms_trusted_op() = '';
    v_actor     uuid;
BEGIN
    IF TG_OP = 'DELETE' THEN
        IF v_untrusted THEN
            PERFORM hms_require_permission('WARD_MANAGE');
        END IF;
        IF EXISTS (SELECT 1 FROM admissions a WHERE a.bed_id = OLD.id AND a.discharged_at IS NULL) THEN
            RAISE EXCEPTION USING ERRCODE = 'HB010', MESSAGE = 'BED_STATUS_CONFLICT: a bed with an admitted patient cannot be removed';
        END IF;
        RETURN OLD;
    END IF;

    IF TG_OP = 'INSERT' THEN
        IF v_untrusted THEN
            PERFORM hms_require_permission('WARD_MANAGE');
            IF NEW.occupied OR NEW.status IN ('OCCUPIED', 'CLEANING') THEN
                RAISE EXCEPTION USING ERRCODE = 'HB010', MESSAGE = 'BED_STATUS_CONFLICT: a new bed starts as AVAILABLE or OUT_OF_SERVICE';
            END IF;
        ELSIF NEW.occupied AND NEW.status = 'AVAILABLE' THEN
            NEW.status := 'OCCUPIED';   -- V15 dönemi veri ve demo seed'i yalnızca occupied gönderir
        END IF;
        NEW.status_changed_at := now();
        NEW.status_changed_by := hms_actor_staff_member_id();
    ELSE
        IF v_untrusted THEN
            v_actor := hms_require_actor();
            IF (NEW.id, NEW.ward_id, NEW.label) IS DISTINCT FROM (OLD.id, OLD.ward_id, OLD.label) THEN
                PERFORM hms_require_permission('WARD_MANAGE');
                IF NEW.ward_id IS DISTINCT FROM OLD.ward_id AND OLD.status = 'OCCUPIED' THEN
                    RAISE EXCEPTION USING ERRCODE = 'HB010', MESSAGE = 'BED_STATUS_CONFLICT: an occupied bed cannot move to another ward';
                END IF;
            END IF;
            IF NEW.occupied IS DISTINCT FROM OLD.occupied AND NEW.status IS NOT DISTINCT FROM OLD.status THEN
                RAISE EXCEPTION USING ERRCODE = 'HB010', MESSAGE = 'BED_STATUS_CONFLICT: occupancy changes only through admission and discharge';
            END IF;
            IF NEW.status IS DISTINCT FROM OLD.status THEN
                IF NEW.status = 'OCCUPIED' THEN
                    RAISE EXCEPTION USING ERRCODE = 'HB010', MESSAGE = 'BED_STATUS_CONFLICT: a bed becomes occupied only through an admission';
                END IF;
                IF EXISTS (SELECT 1 FROM admissions a WHERE a.bed_id = OLD.id AND a.discharged_at IS NULL) THEN
                    RAISE EXCEPTION USING ERRCODE = 'HB010', MESSAGE = 'BED_STATUS_CONFLICT: discharge the patient to free the bed';
                END IF;
                IF NOT (OLD.status = 'CLEANING' AND NEW.status = 'AVAILABLE'
                        AND has_permission(v_actor, 'BED_CLEANING_COMPLETE')) THEN
                    PERFORM hms_require_permission('BED_STATUS_MANAGE');
                END IF;
            ELSIF NEW.status_reason IS DISTINCT FROM OLD.status_reason THEN
                PERFORM hms_require_permission('BED_STATUS_MANAGE');
            END IF;
        END IF;

        IF NEW.status IS DISTINCT FROM OLD.status THEN
            -- Eski gerekçe yeni duruma taşınmaz; geçmişi denetim kaydındadır.
            IF NEW.status_reason IS NOT DISTINCT FROM OLD.status_reason THEN
                NEW.status_reason := NULL;
            END IF;
            NEW.status_changed_at := now();
            NEW.status_changed_by := hms_actor_staff_member_id();
        ELSE
            NEW.status_changed_at := OLD.status_changed_at;
            NEW.status_changed_by := OLD.status_changed_by;
        END IF;
    END IF;

    NEW.occupied := NEW.status = 'OCCUPIED';
    IF NEW.status = 'OUT_OF_SERVICE' AND nullif(btrim(NEW.status_reason), '') IS NULL THEN
        PERFORM hms_raise_validation('hospital_beds', (
            SELECT jsonb_build_array(jsonb_build_object(
                       'field',     'statusReason',
                       'column',    'status_reason',
                       'dataType',  'text',
                       'error',     'REQUIRED',
                       'message',   format(e.message_tr, 'Kullanım dışı gerekçesi'),
                       'messageEn', format(e.message_en, 'Out-of-service reason')))
            FROM validation_error_codes e
            WHERE e.code = 'REQUIRED'));
    END IF;
    RETURN NEW;
END
$$;

CREATE TRIGGER trg_10_hospital_wards_guard BEFORE INSERT OR UPDATE OR DELETE ON hospital_wards
    FOR EACH ROW EXECUTE FUNCTION hms_guard('WARD_MANAGE', 'WARD_MANAGE', 'WARD_MANAGE');
CREATE TRIGGER trg_20_hospital_wards_rules BEFORE UPDATE ON hospital_wards
    FOR EACH ROW EXECUTE FUNCTION hospital_wards_rules();
CREATE TRIGGER trg_30_hospital_wards_validate BEFORE INSERT OR UPDATE ON hospital_wards
    FOR EACH ROW EXECUTE FUNCTION hms_validate_row();
CREATE TRIGGER trg_90_hospital_wards_audit AFTER INSERT OR UPDATE OR DELETE ON hospital_wards
    FOR EACH ROW EXECUTE FUNCTION audit_row_change('HOSPITAL_WARD', 'id');

CREATE TRIGGER trg_20_hospital_beds_rules BEFORE INSERT OR UPDATE OR DELETE ON hospital_beds
    FOR EACH ROW EXECUTE FUNCTION hospital_beds_rules();
CREATE TRIGGER trg_30_hospital_beds_validate BEFORE INSERT OR UPDATE ON hospital_beds
    FOR EACH ROW EXECUTE FUNCTION hms_validate_row();
CREATE TRIGGER trg_40_hospital_beds_touch BEFORE INSERT OR UPDATE ON hospital_beds
    FOR EACH ROW EXECUTE FUNCTION hms_touch();
CREATE TRIGGER trg_90_hospital_beds_audit AFTER INSERT OR UPDATE OR DELETE ON hospital_beds
    FOR EACH ROW EXECUTE FUNCTION audit_row_change('HOSPITAL_BED', 'id', 'created_at,updated_at,version,status_changed_at,occupied');

-- -----------------------------------------------------------------------------
-- 3. Yatış ve taburcu (V18) yatak durumunu kullanır
-- -----------------------------------------------------------------------------
-- Yatış yalnızca AVAILABLE yatağa ve kullanımdaki servise yapılır. Gövdenin geri kalanı V18 ile aynıdır.
CREATE OR REPLACE FUNCTION admissions_rules() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path = public, pg_temp
AS $$
DECLARE
    v_untrusted   boolean := hms_trusted_op() = '';
    v_status      text;
    v_ward_active boolean;
BEGIN
    IF TG_OP = 'INSERT' THEN
        IF v_untrusted THEN
            NEW.admitted_at := now();
            NEW.admitted_by := hms_actor_staff_member_id();
        END IF;
        SELECT b.status, w.is_active INTO v_status, v_ward_active
          FROM hospital_beds b
          JOIN hospital_wards w ON w.id = b.ward_id
         WHERE b.id = NEW.bed_id
           FOR UPDATE OF b;
        IF NOT FOUND THEN
            RETURN NEW;   -- yatak yok veya verilmemiş: yabancı anahtar (23503) ya da HV001 reddeder
        END IF;
        IF v_status <> 'AVAILABLE' OR NOT v_ward_active THEN
            RAISE EXCEPTION USING ERRCODE = 'HB008', MESSAGE = 'BED_NOT_AVAILABLE: the bed is not available or its ward is not in use';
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

-- Yatışta yatak OCCUPIED olur; taburcuda veya açık yatış hastayla birlikte silinince CLEANING olur.
CREATE OR REPLACE FUNCTION admissions_bed_occupancy() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path = public, pg_temp
AS $$
DECLARE
    v_previous text := hms_trusted_op();
BEGIN
    PERFORM set_config('hms.trusted_op', 'system', true);
    IF TG_OP = 'INSERT' THEN
        UPDATE hospital_beds SET status = 'OCCUPIED' WHERE id = NEW.bed_id;
    ELSIF TG_OP = 'UPDATE' AND OLD.discharged_at IS NULL AND NEW.discharged_at IS NOT NULL THEN
        UPDATE hospital_beds SET status = 'CLEANING' WHERE id = NEW.bed_id;
    ELSIF TG_OP = 'DELETE' AND OLD.discharged_at IS NULL THEN
        UPDATE hospital_beds SET status = 'CLEANING' WHERE id = OLD.bed_id;
    END IF;
    PERFORM set_config('hms.trusted_op', v_previous, true);
    RETURN NULL;
END
$$;

-- -----------------------------------------------------------------------------
-- 4. İzinler
-- -----------------------------------------------------------------------------
INSERT INTO permissions (id, code, module, story, description_tr, description_en) VALUES
(28, 'WARD_MANAGE',           'inpatient', 'US-24',
 'Servis ve yatak ekleme, düzenleme, servisi açma/kapatma ve boş yatağı silme',
 'Add and edit wards and beds, open or close wards and remove empty beds'),
(29, 'BED_STATUS_MANAGE',     'inpatient', 'US-24',
 'Boş yatağın durumunu değiştirme (müsait, temizlik bekliyor, gerekçeli kullanım dışı)',
 'Change the status of a bed without a patient (available, cleaning, out of service with a reason)'),
(30, 'BED_CLEANING_COMPLETE', 'inpatient', 'US-24',
 'Temizlenen yatağı müsait yapma ve temizlik bekleyen yatakları görme',
 'Mark cleaned beds as available and see beds waiting for cleaning');

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
JOIN permissions p
  ON (r.code = 'Nurse' AND p.code IN ('BED_STATUS_MANAGE', 'ADMISSION_MANAGE'))
  OR (r.code = 'CleaningStaff' AND p.code = 'BED_CLEANING_COMPLETE')
ON CONFLICT DO NOTHING;

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'hms_app') THEN
        GRANT SELECT, INSERT, UPDATE, DELETE ON hospital_wards, hospital_beds TO hms_app;
    END IF;
END
$$;

SELECT set_config('hms.trusted_op', '', false);
