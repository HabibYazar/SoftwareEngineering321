-- =============================================================================
-- HMS Community | Flyway migration V29
-- US-16 (#111): randevusuna gelmeyen hasta için "Gelmedi" (NO_SHOW) durumu.
-- Gereksinimler: SRS 3.4, FR-16.8 – FR-16.11, DR-16.5 – DR-16.7.
--
-- Bugüne kadar gelmeyen hastanın randevusu hep SCHEDULED kalıyordu; listelerde ve grafiklerde
-- hâlâ bekleyen bir randevu gibi görünüyordu.
--
-- V27'deki geçişlere şunlar eklenir (diğerleri değişmez, kalan her geçiş HB001 ile reddedilir):
--   SCHEDULED -> NO_SHOW   APPOINTMENT_CHECK_IN; yalnızca randevu saati geçtikten sonra
--   NO_SHOW   -> WAITING   APPOINTMENT_CHECK_IN; hasta geç geldiyse veya yanlış işaretlendiyse
-- Hastanın gelip gelmediğini kaydetmek resepsiyonda tek iştir, bu yüzden yeni izin açılmaz.
-- Gelmedi durumundaki randevu taşınamaz, iptal edilemez ve muayenesi başlatılamaz (HB001, HB005);
-- önce geliş kaydedilir. Gelip muayeneden önce ayrılan hasta Gelmedi değildir: WAITING -> CANCELLED (V27).
-- Slot indeksleri (V6, V17) değişmez: saat geçmişte olduğu için slot yeniden verilemez, geç gelen
-- hastanın kaydı da çakışma olmadan geri alınabilir.
-- Her geçiş V6'daki tetikleyiciyle önceki ve yeni durumuyla loglanır (RECORD_UPDATE).
--
-- Backend için:
--   * Geç gelişin yalnızca randevu gününde (hastane saatiyle) kaydedilmesi, gelişte olduğu gibi
--     backend servisinde denetlenir (FR-16.6, FR-16.11).
--   * Bu migration backend değişikliğinden önce birleşebilir: işaretleme yapılmadıkça hiçbir randevu
--     NO_SHOW olmaz. Backend, AppointmentStatus içinde NO_SHOW tanımlanmadan bu durumu yazmamalıdır.
--   * Saati geçmiş SCHEDULED randevular otomatik işaretlenmez: hekim muayeneyi sonradan girebilir (FR-15.10).
-- Veri satırı EKLEMEZ, kişi verisi içermez.
-- =============================================================================

SELECT set_config('hms.trusted_op', 'migration', false);

ALTER TABLE appointments DROP CONSTRAINT ck_appointments_status;
ALTER TABLE appointments ADD CONSTRAINT ck_appointments_status
    CHECK (status IN ('SCHEDULED', 'WAITING', 'IN_EXAMINATION', 'CANCELLED', 'COMPLETED', 'NO_SHOW'));

UPDATE permissions
   SET description_tr = 'Hastanın gelip gelmediğini kaydetme (randevu Bekliyor veya Gelmedi durumuna geçer)',
       description_en = 'Record whether the patient came (the appointment becomes Waiting or No-Show)'
 WHERE code = 'APPOINTMENT_CHECK_IN';

-- V27 ile aynı; yalnızca NO_SHOW geçişleri eklendi.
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
    ELSIF OLD.status IN ('SCHEDULED', 'NO_SHOW') AND NEW.status = 'WAITING' THEN
        IF v_untrusted THEN
            PERFORM hms_require_permission('APPOINTMENT_CHECK_IN');
        END IF;
    ELSIF OLD.status = 'SCHEDULED' AND NEW.status = 'NO_SHOW' THEN
        IF v_untrusted THEN
            PERFORM hms_require_permission('APPOINTMENT_CHECK_IN');
        END IF;
        IF OLD.starts_at > now() THEN
            RAISE EXCEPTION USING ERRCODE = 'HB001', MESSAGE = 'APPOINTMENT_STATE_CONFLICT: the appointment time has not passed yet';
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

SELECT set_config('hms.trusted_op', '', false);
