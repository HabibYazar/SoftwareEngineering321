-- =============================================================================
-- HMS Community | Flyway migration V6
-- US-11 (#181/#185), US-12 (#174/#176), US-13 (#97/#98), US-14 (#101/#103): randevular.
--
-- #183 ve #102 (veri iş akışı) için henüz birleşmiş bir şema bulunmadığından, backend
-- issue'larının ihtiyaç duyduğu tablolar EK olarak burada tanımlanır; V1-V5'teki hiçbir
-- nesne değiştirilmez. Veri politikası: bu migration kişi, çalışma saati veya randevu
-- satırı EKLEMEZ (demo çalışma saatleri db/seed konumundadır).
--
-- Çakışma güvenliği: her slot 15 dakikadır ve çeyrek saate hizalıdır (CHECK). Aynı
-- uzunlukta ve aynı ızgarada iki slot ancak başlangıçları eşitse çakışır; bu yüzden
-- (physician_id, starts_at) üzerindeki kısmi UNIQUE indeks çakışmayı tam olarak engeller.
-- İptal edilen randevu indeksin dışında kaldığı için slot kendiliğinden boşalır.
--
-- Uygulama katmanı aynı kuralları önce kendisi uygular (anlaşılır hata mesajı için);
-- buradaki kısıt ve tetikleyiciler eşzamanlı istekler için son güvencedir.
-- =============================================================================

SELECT set_config('hms.trusted_op', 'migration', false);

INSERT INTO hms_error_codes (sqlstate, name, http_status, message_tr, message_en, story) VALUES
('HB001', 'APPOINTMENT_STATE_CONFLICT', 409,
 'Randevunun durumu bu işleme izin vermiyor.', 'The appointment status does not allow this operation.', 'US-11, US-12, US-13, US-15'),
('HB002', 'PHYSICIAN_NOT_BOOKABLE', 409,
 'Bu doktor için randevu verilemiyor.', 'This physician cannot be booked.', 'US-11'),
('HB003', 'APPOINTMENT_IN_PAST', 400,
 'Geçmiş bir zamana randevu verilemez.', 'An appointment cannot start in the past.', 'US-11, US-13'),
('HB004', 'OUTSIDE_WORKING_HOURS', 400,
 'Randevu doktorun çalışma saatleri dışındadır.', 'The appointment is outside the physician''s working hours.', 'US-11, US-13'),
('HC002', 'NOT_ASSIGNED_PHYSICIAN', 403,
 'Bu işlemi yalnızca randevunun doktoru yapabilir.', 'Only the assigned physician may perform this operation.', 'US-14, US-15, US-17.1');

INSERT INTO audit_actions (id, code, category, description_tr, description_en) VALUES
(25, 'RECORD_CANCEL', 'DATA', 'Kayıt iptali (ör. randevu iptali)', 'Record cancelled (e.g. appointment)');

INSERT INTO audit_entity_types (id, code, table_name, description_tr) VALUES
(10, 'WORKING_HOURS', 'physician_working_hours', 'Doktor çalışma saati'),
(11, 'APPOINTMENT',   'appointments',            'Randevu');

-- -----------------------------------------------------------------------------
-- 1. Hastane saat dilimi ve oturum sahibinin personel kimliği
-- -----------------------------------------------------------------------------
-- Çalışma saatleri yerel saattir. Tek doğruluk kaynağı bu fonksiyondur; backend de buradan okur.
CREATE FUNCTION hms_hospital_time_zone() RETURNS text
    LANGUAGE sql IMMUTABLE
AS $$ SELECT 'Europe/Istanbul'::text $$;

-- İşlemi yapan hesabın personel kaydı; hekimin kendi kayıtlarına erişimi bununla denetlenir.
CREATE FUNCTION hms_actor_staff_member_id() RETURNS uuid
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path = public, pg_temp
AS $$
    SELECT a.staff_member_id FROM user_accounts a WHERE a.id = hms_actor_id() AND a.status = 'ACTIVE'
$$;

CREATE FUNCTION hms_require_assigned_physician(p_physician uuid) RETURNS void
    LANGUAGE plpgsql STABLE
    SET search_path = public, pg_temp
AS $$
BEGIN
    IF hms_actor_staff_member_id() IS DISTINCT FROM p_physician THEN
        RAISE EXCEPTION USING ERRCODE = 'HC002', MESSAGE = 'NOT_ASSIGNED_PHYSICIAN';
    END IF;
END
$$;

-- -----------------------------------------------------------------------------
-- 2. Çalışma saatleri (US-11: yalnızca çalışma saatleri içindeki slotlar sunulur)
-- -----------------------------------------------------------------------------
CREATE TABLE physician_working_hours (
    id              uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
    staff_member_id uuid        NOT NULL REFERENCES staff_members (id) ON DELETE CASCADE,
    day_of_week     smallint    NOT NULL,                  -- ISO: 1 = Pazartesi ... 7 = Pazar
    starts_at       time        NOT NULL,
    ends_at         time        NOT NULL,
    created_at      timestamptz NOT NULL DEFAULT now(),
    updated_at      timestamptz NOT NULL DEFAULT now(),
    version         bigint      NOT NULL DEFAULT 0,
    CONSTRAINT uq_physician_working_hours UNIQUE (staff_member_id, day_of_week, starts_at),
    CONSTRAINT ck_physician_working_hours_day CHECK (day_of_week BETWEEN 1 AND 7),
    CONSTRAINT ck_physician_working_hours_order CHECK (starts_at < ends_at),
    CONSTRAINT ck_physician_working_hours_alignment CHECK (
        mod(extract(epoch FROM starts_at), 900) = 0 AND mod(extract(epoch FROM ends_at), 900) = 0)
);

CREATE TRIGGER trg_10_physician_working_hours_guard BEFORE INSERT OR UPDATE OR DELETE ON physician_working_hours
    FOR EACH ROW EXECUTE FUNCTION hms_guard('DEPARTMENT_MANAGE', 'DEPARTMENT_MANAGE', 'DEPARTMENT_MANAGE');
CREATE TRIGGER trg_40_physician_working_hours_touch BEFORE INSERT OR UPDATE ON physician_working_hours
    FOR EACH ROW EXECUTE FUNCTION hms_touch();
CREATE TRIGGER trg_90_physician_working_hours_audit AFTER INSERT OR UPDATE OR DELETE ON physician_working_hours
    FOR EACH ROW EXECUTE FUNCTION audit_row_change('WORKING_HOURS', 'id', 'created_at,updated_at,version');

-- -----------------------------------------------------------------------------
-- 3. Randevular
-- -----------------------------------------------------------------------------
-- Hasta tamamen silinirse (patient_delete, gerekçeli) randevuları da silinir; randevusu olan
-- personel silinemez (23503).
CREATE TABLE appointments (
    id           uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
    patient_id   uuid        NOT NULL REFERENCES patients (id) ON DELETE CASCADE,
    physician_id uuid        NOT NULL REFERENCES staff_members (id),
    starts_at    timestamptz NOT NULL,
    ends_at      timestamptz NOT NULL,
    status       text        NOT NULL DEFAULT 'SCHEDULED',
    created_at   timestamptz NOT NULL DEFAULT now(),
    updated_at   timestamptz NOT NULL DEFAULT now(),
    version      bigint      NOT NULL DEFAULT 0,
    -- Muayene kaydının aynı hasta ve doktora bağlanmasını yabancı anahtarla zorunlu kılmak için.
    CONSTRAINT uq_appointments_identity UNIQUE (id, patient_id, physician_id),
    CONSTRAINT ck_appointments_status CHECK (status IN ('SCHEDULED', 'IN_EXAMINATION', 'CANCELLED', 'COMPLETED')),
    CONSTRAINT ck_appointments_duration CHECK (ends_at = starts_at + interval '15 minutes'),
    CONSTRAINT ck_appointments_alignment CHECK (mod(extract(epoch FROM starts_at), 900) = 0)
);
CREATE UNIQUE INDEX uq_appointments_active_slot ON appointments (physician_id, starts_at) WHERE status <> 'CANCELLED';
CREATE INDEX idx_appointments_schedule ON appointments (physician_id, starts_at);
CREATE INDEX idx_appointments_patient  ON appointments (patient_id, starts_at);

-- İzin ve durum kuralları:
--   ekleme                     APPOINTMENT_CREATE, yalnızca SCHEDULED
--   SCHEDULED -> CANCELLED     APPOINTMENT_CANCEL
--   SCHEDULED saat değişikliği APPOINTMENT_RESCHEDULE
--   SCHEDULED -> IN_EXAMINATION -> COMPLETED   ENCOUNTER_MANAGE ve yalnızca randevunun doktoru (US-15)
--   silme                      yalnızca hastanın gerekçeli tam silinmesiyle (PATIENT_DELETE)
-- Hasta ve doktor sonradan değiştirilemez; diğer tüm geçişler HB001 ile reddedilir.
CREATE FUNCTION appointments_guard() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path = public, pg_temp
AS $$
DECLARE
    v_untrusted boolean := hms_trusted_op() = '';
    v_moved     boolean;
BEGIN
    IF TG_OP = 'DELETE' THEN
        IF v_untrusted THEN
            PERFORM hms_require_permission('PATIENT_DELETE');
        END IF;
        PERFORM hms_require_delete_reason(TG_TABLE_NAME);
        RETURN OLD;
    END IF;

    IF TG_OP = 'INSERT' THEN
        IF v_untrusted THEN
            PERFORM hms_require_permission('APPOINTMENT_CREATE');
        END IF;
        IF NEW.status <> 'SCHEDULED' THEN
            RAISE EXCEPTION USING ERRCODE = 'HB001', MESSAGE = 'APPOINTMENT_STATE_CONFLICT: new appointments are SCHEDULED';
        END IF;
        RETURN NEW;
    END IF;

    IF v_untrusted THEN
        PERFORM hms_require_actor();
    END IF;
    IF (NEW.id, NEW.patient_id, NEW.physician_id) IS DISTINCT FROM (OLD.id, OLD.patient_id, OLD.physician_id) THEN
        RAISE EXCEPTION USING ERRCODE = 'HB001', MESSAGE = 'APPOINTMENT_STATE_CONFLICT: patient and physician cannot change';
    END IF;
    v_moved := (NEW.starts_at, NEW.ends_at) IS DISTINCT FROM (OLD.starts_at, OLD.ends_at);

    IF NEW.status = OLD.status THEN
        IF v_moved THEN
            IF v_untrusted THEN
                PERFORM hms_require_permission('APPOINTMENT_RESCHEDULE');
            END IF;
            IF OLD.status <> 'SCHEDULED' THEN
                RAISE EXCEPTION USING ERRCODE = 'HB001', MESSAGE = 'APPOINTMENT_STATE_CONFLICT: only SCHEDULED appointments can move';
            END IF;
        END IF;
        RETURN NEW;
    END IF;

    IF v_moved THEN
        RAISE EXCEPTION USING ERRCODE = 'HB001', MESSAGE = 'APPOINTMENT_STATE_CONFLICT: status and time cannot change together';
    ELSIF OLD.status = 'SCHEDULED' AND NEW.status = 'CANCELLED' THEN
        IF v_untrusted THEN
            PERFORM hms_require_permission('APPOINTMENT_CANCEL');
        END IF;
    ELSIF (OLD.status = 'SCHEDULED' AND NEW.status = 'IN_EXAMINATION')
       OR (OLD.status = 'IN_EXAMINATION' AND NEW.status = 'COMPLETED') THEN
        IF v_untrusted THEN
            PERFORM hms_require_permission('ENCOUNTER_MANAGE');
            PERFORM hms_require_assigned_physician(OLD.physician_id);
        END IF;
    ELSE
        RAISE EXCEPTION USING ERRCODE = 'HB001',
            MESSAGE = format('APPOINTMENT_STATE_CONFLICT: %s -> %s is not allowed', OLD.status, NEW.status);
    END IF;
    RETURN NEW;
END
$$;

-- Yeni veya taşınan randevu: doktor randevu verilebilir, zaman gelecekte ve çalışma saatleri içinde olmalıdır.
CREATE FUNCTION appointments_slot_rules() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path = public, pg_temp
AS $$
DECLARE
    v_local timestamp := NEW.starts_at AT TIME ZONE hms_hospital_time_zone();
BEGIN
    IF TG_OP = 'UPDATE' AND NEW.starts_at = OLD.starts_at THEN
        RETURN NEW;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM doctors d WHERE d.id = NEW.physician_id) THEN
        RAISE EXCEPTION USING ERRCODE = 'HB002', MESSAGE = 'PHYSICIAN_NOT_BOOKABLE';
    END IF;
    IF NEW.starts_at <= now() THEN
        RAISE EXCEPTION USING ERRCODE = 'HB003', MESSAGE = 'APPOINTMENT_IN_PAST';
    END IF;
    IF NOT EXISTS (SELECT 1
                   FROM physician_working_hours w
                   WHERE w.staff_member_id = NEW.physician_id
                     AND w.day_of_week = extract(isodow FROM v_local)
                     AND v_local >= v_local::date + w.starts_at
                     AND v_local + interval '15 minutes' <= v_local::date + w.ends_at) THEN
        RAISE EXCEPTION USING ERRCODE = 'HB004', MESSAGE = 'OUTSIDE_WORKING_HOURS';
    END IF;
    RETURN NEW;
END
$$;

-- Güncelleme kaydı: iptal ayrı bir eylem koduyla (US-03 "cancel"), diğerleri önceki/sonraki değerlerle.
CREATE FUNCTION audit_appointment_update() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path = public, pg_temp
AS $$
DECLARE
    v_exclude text[] := ARRAY['created_at', 'updated_at', 'version'];
    v_changes jsonb;
BEGIN
    SELECT jsonb_object_agg(n.key, jsonb_build_array(o.value, n.value))
      INTO v_changes
      FROM jsonb_each(to_jsonb(NEW) - v_exclude) n
      JOIN jsonb_each(to_jsonb(OLD) - v_exclude) o ON o.key = n.key
     WHERE n.value IS DISTINCT FROM o.value;
    IF v_changes IS NOT NULL THEN
        PERFORM audit_write(hms_actor_id(),
                            CASE WHEN NEW.status = 'CANCELLED' AND OLD.status <> 'CANCELLED'
                                 THEN 'RECORD_CANCEL' ELSE 'RECORD_UPDATE' END,
                            'APPOINTMENT', NEW.id, jsonb_build_object('changes', v_changes), 'SUCCESS', hms_session_id());
    END IF;
    RETURN NULL;
END
$$;

CREATE TRIGGER trg_10_appointments_guard BEFORE INSERT OR UPDATE OR DELETE ON appointments
    FOR EACH ROW EXECUTE FUNCTION appointments_guard();
CREATE TRIGGER trg_20_appointments_slot_rules BEFORE INSERT OR UPDATE ON appointments
    FOR EACH ROW EXECUTE FUNCTION appointments_slot_rules();
CREATE TRIGGER trg_40_appointments_touch BEFORE INSERT OR UPDATE ON appointments
    FOR EACH ROW EXECUTE FUNCTION hms_touch();
CREATE TRIGGER trg_90_appointments_audit AFTER INSERT OR DELETE ON appointments
    FOR EACH ROW EXECUTE FUNCTION audit_row_change('APPOINTMENT', 'id', 'created_at,updated_at,version');
CREATE TRIGGER trg_91_appointments_audit_update AFTER UPDATE ON appointments
    FOR EACH ROW EXECUTE FUNCTION audit_appointment_update();

-- -----------------------------------------------------------------------------
-- 4. İzinler: yalnızca hikâyelerde adı geçen roller. Administrator V1 kuralıyla otomatik alır.
-- -----------------------------------------------------------------------------
INSERT INTO permissions (id, code, module, story, description_tr, description_en) VALUES
(11, 'APPOINTMENT_CREATE',     'appointments', 'US-11', 'Uygun slotları görme ve randevu oluşturma', 'View free slots and book appointments'),
(12, 'APPOINTMENT_VIEW',       'appointments', 'US-12, US-13', 'Herhangi bir doktorun günlük randevularını görme', 'View any physician''s daily appointments'),
(13, 'APPOINTMENT_CANCEL',     'appointments', 'US-12', 'Randevu iptali', 'Cancel appointments'),
(14, 'APPOINTMENT_RESCHEDULE', 'appointments', 'US-13', 'Randevuyu başka slota taşıma', 'Move appointments to another slot'),
(15, 'APPOINTMENT_VIEW_OWN',   'appointments', 'US-14', 'Hekimin kendi günlük randevularını görmesi', 'Physician views own daily appointments'),
(16, 'ENCOUNTER_MANAGE',       'outpatient',   'US-15', 'Hekimin kendi randevusunun muayene durumunu yönetmesi', 'Physician manages the examination of own appointments');

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
JOIN permissions p ON (r.code = 'Receptionist' AND p.code IN ('APPOINTMENT_CREATE', 'APPOINTMENT_VIEW',
                                                              'APPOINTMENT_CANCEL', 'APPOINTMENT_RESCHEDULE'))
                   OR (r.code = 'Physician' AND p.code IN ('APPOINTMENT_VIEW_OWN', 'ENCOUNTER_MANAGE'));

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'hms_app') THEN
        -- Çalışma saatlerini yöneten bir API yoktur; backend yalnızca okur. Randevular silinemez.
        GRANT SELECT ON physician_working_hours TO hms_app;
        GRANT SELECT, INSERT, UPDATE ON appointments TO hms_app;
    END IF;
END
$$;

SELECT set_config('hms.trusted_op', '', false);
