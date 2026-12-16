-- =============================================================================
-- HMS Community | Flyway migration V17
-- PO kararları (Final):
--   1. #234 karar 4 (US-11, US-13): bir hastanın aynı başlangıç saatinde yalnızca bir aktif
--      (iptal edilmemiş) randevusu olabilir. İki farklı doktordan aynı saate randevu reddedilir.
--   2. #164/#166 (US-22): yatak doluluk ekranı (WARD_OCCUPANCY_VIEW) Yönetici'nin yanında Hekim,
--      Hemşire ve Resepsiyonist'e de açılır. V15 bu izni yalnızca PO onayıyla başka rollere
--      vermeyi şart koşuyordu; onay #166'dadır.
--
-- Çakışma güvenliği: V6'ya göre her slot 15 dakikadır ve çeyrek saate hizalıdır; bu yüzden aynı
-- hastanın iki aktif randevusu ancak başlangıçları eşitse çakışır. (patient_id, starts_at)
-- üzerindeki kısmi UNIQUE indeks bunu eşzamanlı isteklerde de tam olarak engeller (23505,
-- kısıt adı uq_appointments_patient_active_slot). İptal edilen randevu indeksin dışında kalır.
--
-- Veri politikası: bu migration randevu, kişi veya personel satırı EKLEMEZ.
-- =============================================================================

SELECT set_config('hms.trusted_op', 'migration', false);

-- -----------------------------------------------------------------------------
-- 1. Hasta başına aynı saatte tek aktif randevu
-- -----------------------------------------------------------------------------
-- Var olan veri kuralı zaten bozuyorsa anlaşılır bir mesajla durur (indeks oluşturulmadan önce).
DO $$
DECLARE
    v_pairs bigint;
BEGIN
    SELECT count(*) INTO v_pairs
      FROM (SELECT 1
              FROM appointments
             WHERE status <> 'CANCELLED'
             GROUP BY patient_id, starts_at
            HAVING count(*) > 1) d;
    IF v_pairs > 0 THEN
        RAISE EXCEPTION USING
            ERRCODE = '23505',
            MESSAGE = format('V17: %s patient/start-time pairs already have more than one active appointment', v_pairs),
            HINT    = 'Cancel the extra appointments first: SELECT patient_id, starts_at FROM appointments '
                      'WHERE status <> ''CANCELLED'' GROUP BY 1, 2 HAVING count(*) > 1;';
    END IF;
END
$$;

CREATE UNIQUE INDEX uq_appointments_patient_active_slot ON appointments (patient_id, starts_at)
    WHERE status <> 'CANCELLED';

-- -----------------------------------------------------------------------------
-- 2. Yatak doluluk ekranı: Hekim, Hemşire ve Resepsiyonist (Administrator zaten sahip)
-- -----------------------------------------------------------------------------
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
JOIN permissions p ON p.code = 'WARD_OCCUPANCY_VIEW'
WHERE r.code IN ('Physician', 'Nurse', 'Receptionist')
ON CONFLICT DO NOTHING;   -- bir ortamda yönetici izni arayüzden önceden vermiş olabilir

SELECT set_config('hms.trusted_op', '', false);
