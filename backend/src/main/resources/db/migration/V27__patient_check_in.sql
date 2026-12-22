-- =============================================================================
-- HMS Community | Flyway migration V27
-- US-16 (#111, backend #112): hasta geldiğinde randevu "Bekliyor" (WAITING) durumuna geçer.
-- Gereksinimler: SRS 3.4, DR-16.1 – DR-16.4.
-- Önce V22 olarak birleşmişti (#346); #352 V22–V26 numaralarını kullandığı için aynı içerikle V27 oldu.
--
-- V6'daki geçişlere şunlar eklenir (diğerleri değişmez, kalan her geçiş HB001 ile reddedilir):
--   SCHEDULED -> WAITING         APPOINTMENT_CHECK_IN (yeni izin: Receptionist; Administrator otomatik)
--   WAITING   -> IN_EXAMINATION  ENCOUNTER_MANAGE ve yalnızca randevunun doktoru (US-15)
--   WAITING   -> CANCELLED       APPOINTMENT_CANCEL (hasta muayeneden önce ayrılırsa)
-- Gelişi kaydetmek muayene için şart değildir: SCHEDULED -> IN_EXAMINATION aynen kalır.
-- Bekleyen randevu taşınamaz (V6: yalnızca SCHEDULED taşınır) ve slotunu hem doktor hem hasta için
-- dolu tutar (V6 ve V17 indeksleri yalnızca CANCELLED durumunu dışarıda bırakır).
-- Geliş, V6'daki tetikleyiciyle önceki ve yeni durumuyla loglanır (RECORD_UPDATE).
--
-- Backend (#112) için:
--   * Gelişin yalnızca randevu gününde (hastane saatiyle) kaydedilmesi, FR-15.10'daki gün kuralı gibi
--     backend servisinde denetlenir (FR-16.6), veritabanında değil.
--   * Bu migration backend değişikliğinden önce birleşebilir: geliş kaydı yapılmadıkça hiçbir randevu
--     WAITING olmaz. Backend, AppointmentStatus içinde WAITING tanımlanmadan bu durumu yazmamalıdır.
-- Kişi verisi içermez.
-- =============================================================================

SELECT set_config('hms.trusted_op', 'migration', false);

ALTER TABLE appointments DROP CONSTRAINT ck_appointments_status;
ALTER TABLE appointments ADD CONSTRAINT ck_appointments_status
    CHECK (status IN ('SCHEDULED', 'WAITING', 'IN_EXAMINATION', 'CANCELLED', 'COMPLETED'));

UPDATE hms_error_codes SET story = 'US-11, US-12, US-13, US-15, US-16' WHERE sqlstate = 'HB001';

-- V6 ile aynı; yalnızca WAITING geçişleri eklendi.
CREATE OR REPLACE FUNCTION appointments_guard() RETURNS trigger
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
    ELSIF OLD.status = 'SCHEDULED' AND NEW.status = 'WAITING' THEN
        IF v_untrusted THEN
            PERFORM hms_require_permission('APPOINTMENT_CHECK_IN');
        END IF;
    ELSIF OLD.status IN ('SCHEDULED', 'WAITING') AND NEW.status = 'CANCELLED' THEN
        IF v_untrusted THEN
            PERFORM hms_require_permission('APPOINTMENT_CANCEL');
        END IF;
    ELSIF (OLD.status IN ('SCHEDULED', 'WAITING') AND NEW.status = 'IN_EXAMINATION')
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

-- V8 ile aynı; muayene, bekleyen randevu için de açılabilir. V8'de randevu ve muayene satırları aynı
-- işlemde istenen sırayla yazılabiliyordu; WAITING eklenmezse önce muayeneyi yazmak reddedilirdi.
CREATE OR REPLACE FUNCTION encounters_guard() RETURNS trigger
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
        IF NEW.status <> 'IN_EXAMINATION' OR v_appointment NOT IN ('SCHEDULED', 'WAITING', 'IN_EXAMINATION') THEN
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

-- -----------------------------------------------------------------------------
-- İzin: yalnızca hikâyede adı geçen rol. Administrator V1 kuralıyla otomatik alır.
-- -----------------------------------------------------------------------------
INSERT INTO permissions (id, code, module, story, description_tr, description_en) VALUES
(31, 'APPOINTMENT_CHECK_IN', 'appointments', 'US-16',
 'Hastanın gelişini kaydetme (randevu Bekliyor durumuna geçer)',
 'Record the arrival of a patient (the appointment becomes Waiting)');

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
JOIN permissions p ON r.code = 'Receptionist' AND p.code = 'APPOINTMENT_CHECK_IN';

SELECT set_config('hms.trusted_op', '', false);
