-- =============================================================================
-- HMS Community | Flyway migration V13
-- US-15 (#106, backend #108): randevu ile muayene birlikte tamamlanır.
--
-- V8 sözleşmesi ("tamamlama: appointments.status -> COMPLETED ve encounters.status ->
-- COMPLETED AYNI işlemde") yalnızca belgelenmişti; veritabanı, muayenesi hâlâ IN_EXAMINATION
-- olan bir randevunun COMPLETED yapılmasına izin veriyordu (#108'deki bulgu). #108'de seçilen
-- A seçeneğiyle kural artık veritabanındadır. İşlem commit edilirken her randevu için:
--
--     randevu COMPLETED  <=>  randevunun muayenesi COMPLETED
--
-- Kural bozulursa işlem HB005 (409 ENCOUNTER_STATE_CONFLICT) ile geri alınır.
--
-- Denetim ertelenmiştir (DEFERRABLE INITIALLY DEFERRED): backend iki satırı aynı işlemde ve
-- istediği sırayla güncelleyebilir; kontrol COMMIT anında çalışır. Bu yüzden hata UPDATE
-- ifadesinde değil, commit sırasında gelir.
--
-- ENCOUNTER_MANAGE izni V6'da tanımlanmış ve Hekime verilmiştir; bu migration izin eklemez.
-- İznin backend Permission enum'una eklenmesi #108'in (backend) işidir.
-- Kişi verisi içermez. Mevcut veride kurala aykırı bir randevu varsa migration durur.
-- =============================================================================

SELECT set_config('hms.trusted_op', 'migration', false);

-- Mevcut veri: kurala aykırı randevu varsa sessizce geçmek yerine dur.
DO $$
DECLARE
    v_count bigint;
BEGIN
    SELECT count(*) INTO v_count
    FROM appointments a
    WHERE (a.status = 'COMPLETED') <> EXISTS (SELECT 1 FROM encounters e
                                              WHERE e.appointment_id = a.id AND e.status = 'COMPLETED');
    IF v_count > 0 THEN
        RAISE EXCEPTION USING ERRCODE = 'HB005',
            MESSAGE = format('ENCOUNTER_STATE_CONFLICT: %s existing appointment(s) break the completion rule; fix them before V13',
                             v_count);
    END IF;
END
$$;

-- Hem randevu hem muayene tetikleyicisi bu fonksiyonu kullanır. Commit anındaki güncel durumu
-- (aynı işlemdeki tüm değişiklikler dahil) okur.
CREATE FUNCTION appointment_encounter_completion_check() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path = public, pg_temp
AS $$
DECLARE
    v_appointment uuid;
    v_status      text;
    v_completed   boolean;
BEGIN
    IF TG_TABLE_NAME = 'appointments' THEN
        v_appointment := NEW.id;
    ELSIF TG_OP = 'DELETE' THEN
        v_appointment := OLD.appointment_id;
    ELSE
        v_appointment := NEW.appointment_id;
    END IF;

    SELECT a.status INTO v_status FROM appointments a WHERE a.id = v_appointment;
    IF NOT FOUND THEN
        RETURN NULL;  -- randevu, hastanın gerekçeli tam silinmesiyle birlikte silindi
    END IF;
    v_completed := EXISTS (SELECT 1 FROM encounters e
                           WHERE e.appointment_id = v_appointment AND e.status = 'COMPLETED');

    IF (v_status = 'COMPLETED') <> v_completed THEN
        RAISE EXCEPTION USING ERRCODE = 'HB005',
            MESSAGE = CASE WHEN v_completed
                THEN 'ENCOUNTER_STATE_CONFLICT: the encounter is completed but its appointment is not'
                ELSE 'ENCOUNTER_STATE_CONFLICT: a completed appointment needs a completed encounter in the same transaction'
            END;
    END IF;
    RETURN NULL;
END
$$;

-- Randevu: yalnızca COMPLETED durumuna girerken veya bu durumdan çıkarken (iptal ve taşıma etkilenmez).
CREATE CONSTRAINT TRIGGER trg_95_appointments_completion
    AFTER UPDATE OF status ON appointments
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW
    WHEN (NEW.status = 'COMPLETED' OR OLD.status = 'COMPLETED')
    EXECUTE FUNCTION appointment_encounter_completion_check();

-- Muayene: oluşturma, durum değişikliği ve silme.
CREATE CONSTRAINT TRIGGER trg_95_encounters_completion
    AFTER INSERT OR UPDATE OF status OR DELETE ON encounters
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW
    EXECUTE FUNCTION appointment_encounter_completion_check();

COMMENT ON FUNCTION appointment_encounter_completion_check() IS
    'V13 (US-15, #108): at commit, an appointment is COMPLETED if and only if its encounter is COMPLETED; otherwise HB005.';

SELECT set_config('hms.trusted_op', '', false);
