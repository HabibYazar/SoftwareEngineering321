-- =============================================================================
-- HMS Community | Flyway yinelenebilir (repeatable) migration: laboratuvar demo senaryoları
--
-- YALNIZCA YEREL DEMO İÇİNDİR (HMS_FLYWAY_LOCATIONS içinde classpath:db/seed). US-19, US-20 ve US-21
-- ekranlarının ve uçlarının hazır örneklerle denenmesi içindir. us99_demo_hospital_activity rastgele istekler
-- üretir; bu dosya adı, değeri ve durumu bilinen altı hasta ekler.
--
-- doctor.demo hesabının muayeneleri:
--   Nermin Laborant   diyabet izlemi: iki eski muayenede düşen değerler ve BUGÜN SÜREN bir muayene
--                     (GLU sonuçlandı; HBA1C ve CREA bekliyor). Yeni istek ve "zaten bekliyor" (409) burada denenir.
--   Levent Tahlilci   kansızlık: düşük HGB, notlu yüksek PLT; son muayenede PLT bekliyor.
--   Figen Numuneci    sağlık taraması: katalogdaki 16 testin tümü normal; HGB ve K sınır değerdedir (sınır = NORMAL).
-- Acil Tıp muayeneleri (doktorların hesabı yoktur; istekler lab.demo çalışma listesinde görünür):
--   Tuncay Tüpçü      böbrek işlevi bozuk, notlu yüksek K ve düşük NA
--   Sevgi Santrifüj   bugün: WBC yüksek; CRP ve K bekliyor
--   Orhan Mikroskop   bugün: dört test bekliyor
--
-- İçerik sentetiktir: kimlik numaraları 000 ile başlar, telefonlar 000 alan kodludur. Tarihler ilk çalıştırma gününe
-- görelidir. Yineleme güvenliği: kimlikler belirlenimcidir; var olan hasta ve muayene atlanır, sonradan girilen
-- sonuçlar değişmez, hiçbir kayıt silinmez.
-- =============================================================================

SELECT set_config('hms.trusted_op', 'migration', true);

CREATE OR REPLACE FUNCTION pg_temp.lab_demo_id(p_key text) RETURNS uuid LANGUAGE sql IMMUTABLE AS $$
    SELECT overlay(overlay(md5('hms-demo-lab:' || p_key) placing '4' from 13) placing '8' from 17)::uuid
$$;

-- Geçmiş tarihli satırlar için, yalnızca bu işlem süresince (us99_demo_hospital_activity ile aynı yöntem).
ALTER TABLE patients     DISABLE TRIGGER trg_40_patients_touch;
ALTER TABLE appointments DISABLE TRIGGER trg_20_appointments_slot_rules;
ALTER TABLE lab_requests DISABLE TRIGGER trg_40_lab_requests_touch;
ALTER TABLE lab_requests DISABLE TRIGGER trg_20_lab_requests_complete;

CREATE TEMPORARY TABLE demo_lab_patients (key text, n integer, first_name text, last_name text, born date, gender text, level text)
    ON COMMIT DROP;
INSERT INTO demo_lab_patients VALUES
('diabetes', 1, 'Nermin', 'Laborant',  DATE '1966-04-18', 'Female', 'MODERATE'),
('anemia',   2, 'Levent', 'Tahlilci',  DATE '1979-09-02', 'Male',   'MILD'),
('checkup',  3, 'Figen',  'Numuneci',  DATE '1991-12-11', 'Female', 'MILD'),
('kidney',   4, 'Tuncay', 'Tüpçü',     DATE '1953-01-27', 'Male',   'MODERATE'),
('fever',    5, 'Sevgi',  'Santrifüj', DATE '1998-06-30', 'Female', 'MILD'),
('abdomen',  6, 'Orhan',  'Mikroskop', DATE '1984-08-14', 'Male',   'MILD');

INSERT INTO patients (id, national_id, first_name, last_name, date_of_birth, gender, phone, address, condition_level, created_at)
SELECT pg_temp.lab_demo_id('patient:' || p.key), '0002000000' || p.n, p.first_name, p.last_name, p.born, p.gender,
       '+90 000 000 98 0' || p.n, 'Demo Mahallesi, Laboratuvar Sokak No: ' || p.n, p.level, now() - interval '70 days'
FROM demo_lab_patients p
ON CONFLICT DO NOTHING;

-- Muayeneler. days_ago = 0 bugündür; is_open muayene sürer, diğerleri tamamlanır.
CREATE TEMPORARY TABLE demo_lab_visits (key text, patient text, physician_id uuid, days_ago integer, is_open boolean,
                                        complaint text, findings text, diagnosis text) ON COMMIT DROP;
INSERT INTO demo_lab_visits
SELECT v.key, v.patient, coalesce(v.physician_id, (SELECT a.staff_member_id FROM user_accounts a WHERE a.username = 'doctor.demo')),
       v.days_ago, v.is_open, v.complaint, v.findings, v.diagnosis
FROM (VALUES
    ('diabetes-1', 'diabetes', NULL::uuid, 56, false, 'Demo: çok su içme, yorgunluk', 'Demo: genel durum iyi', 'Demo: diyabet, ilaç düzenlendi'),
    ('diabetes-2', 'diabetes', NULL, 28, false, 'Demo: kontrol', 'Demo: genel durum iyi', 'Demo: diyabet, değerler düşüyor'),
    ('diabetes-3', 'diabetes', NULL,  0, true,  NULL, NULL, NULL),
    ('anemia-1',   'anemia',   NULL, 14, false, 'Demo: halsizlik', 'Demo: solukluk', 'Demo: kansızlık, tedavi başlandı'),
    ('anemia-2',   'anemia',   NULL,  1, false, 'Demo: kontrol', 'Demo: yakınma azaldı', 'Demo: kansızlık, izlem'),
    ('checkup-1',  'checkup',  NULL,  5, false, 'Demo: sağlık taraması', 'Demo: olağan muayene', 'Demo: sağlıklı'),
    ('kidney-1',   'kidney',   '5e0d0000-0000-4000-8000-000000000217', 3, false, 'Demo: bulantı, güçsüzlük', 'Demo: ödem', 'Demo: böbrek işlev bozukluğu'),
    ('fever-1',    'fever',    '5e0d0000-0000-4000-8000-000000000211', 0, false, 'Demo: ateş', 'Demo: ateş 38,6', 'Demo: enfeksiyon şüphesi'),
    ('abdomen-1',  'abdomen',  '5e0d0000-0000-4000-8000-000000000216', 0, false, 'Demo: karın ağrısı', 'Demo: hafif hassasiyet', 'Demo: karın ağrısı, tetkik istendi')
) AS v (key, patient, physician_id, days_ago, is_open, complaint, findings, diagnosis);

-- İstekler. value NULL ise sonuç bekleniyordur; işaret (LOW/NORMAL/HIGH) katalog aralığından hesaplanır.
CREATE TEMPORARY TABLE demo_lab_tests (visit text, code text, value numeric, note text) ON COMMIT DROP;
INSERT INTO demo_lab_tests VALUES
('diabetes-1', 'GLU', 186, NULL), ('diabetes-1', 'HBA1C', 9.2, NULL), ('diabetes-1', 'CHOL', 238, NULL), ('diabetes-1', 'TG', 212, NULL),
('diabetes-2', 'GLU', 141, NULL), ('diabetes-2', 'HBA1C', 8.1, NULL),
('diabetes-3', 'GLU', 104, NULL), ('diabetes-3', 'HBA1C', NULL, NULL), ('diabetes-3', 'CREA', NULL, NULL),
('anemia-1', 'HGB', 9.8, NULL), ('anemia-1', 'WBC', 6.2, NULL), ('anemia-1', 'PLT', 412, 'Demo: ölçüm tekrarlandı, sonuç doğrulandı.'),
('anemia-2', 'HGB', 12.4, NULL), ('anemia-2', 'PLT', NULL, NULL),
('checkup-1', 'WBC', 6.8, NULL), ('checkup-1', 'HGB', 12.0, NULL), ('checkup-1', 'PLT', 265, NULL), ('checkup-1', 'GLU', 86, NULL),
('checkup-1', 'HBA1C', 5.1, NULL), ('checkup-1', 'UREA', 28, NULL), ('checkup-1', 'CREA', 0.8, NULL), ('checkup-1', 'ALT', 19, NULL),
('checkup-1', 'AST', 22, NULL), ('checkup-1', 'NA', 140, NULL), ('checkup-1', 'K', 5.1, NULL), ('checkup-1', 'CA', 9.4, NULL),
('checkup-1', 'CHOL', 172, NULL), ('checkup-1', 'TG', 95, NULL), ('checkup-1', 'TSH', 2.1, NULL), ('checkup-1', 'CRP', 1.2, NULL),
('kidney-1', 'K', 6.3, 'Demo: numune hemolizli olabilir, tekrar örnek önerilir.'), ('kidney-1', 'CREA', 2.4, NULL),
('kidney-1', 'UREA', 88, NULL), ('kidney-1', 'NA', 129, NULL),
('fever-1', 'WBC', 17.6, NULL), ('fever-1', 'CRP', NULL, NULL), ('fever-1', 'K', NULL, NULL),
('abdomen-1', 'WBC', NULL, NULL), ('abdomen-1', 'HGB', NULL, NULL), ('abdomen-1', 'ALT', NULL, NULL), ('abdomen-1', 'AST', NULL, NULL);

DO $$
DECLARE
    c_technician constant uuid := '5e0d0000-0000-4000-8000-000000000305';   -- lab.demo
    v_zone  text := hms_hospital_time_zone();
    v_local timestamp := now() AT TIME ZONE v_zone;
    v_visit record;
    v_day   date;
    v_last  timestamp;
    v_start timestamptz;
    v_appointment uuid;
    v_encounter   uuid;
    v_patient     uuid;
BEGIN
    FOR v_visit IN SELECT * FROM demo_lab_visits ORDER BY days_ago DESC, key LOOP
        v_appointment := pg_temp.lab_demo_id('appointment:' || v_visit.key);
        v_encounter   := pg_temp.lab_demo_id('encounter:' || v_visit.key);
        v_patient     := pg_temp.lab_demo_id('patient:' || v_visit.patient);
        CONTINUE WHEN EXISTS (SELECT 1 FROM appointments a WHERE a.id = v_appointment)
                   OR NOT EXISTS (SELECT 1 FROM patients p WHERE p.id = v_patient)
                   OR NOT EXISTS (SELECT 1 FROM doctors d WHERE d.id = v_visit.physician_id);

        -- Eski muayene: o günün (hafta sonuysa önceki cumanın) ilk boş aralığı.
        -- Bugünkü muayene: sonuçlar da geçmişte kalsın diye en az 45 dakika önceki son boş aralık.
        v_day := v_local::date - v_visit.days_ago;
        IF v_visit.days_ago > 0 THEN
            v_day := v_day - greatest(extract(isodow FROM v_day)::integer - 5, 0);
            SELECT min(t) AT TIME ZONE v_zone INTO v_start
              FROM generate_series(v_day + time '09:00', v_day + time '16:45', interval '15 minutes') AS t
             WHERE (t::time < time '12:00' OR t::time >= time '13:00')
               AND NOT EXISTS (SELECT 1 FROM appointments a WHERE a.physician_id = v_visit.physician_id
                                  AND a.starts_at = t AT TIME ZONE v_zone AND a.status <> 'CANCELLED');
        ELSE
            v_last := least(date_bin(interval '15 minutes', v_local - interval '45 minutes', timestamp '2026-01-01'), v_day + time '16:45');
            SELECT max(t) AT TIME ZONE v_zone INTO v_start
              FROM generate_series(v_last - interval '3 hours', v_last, interval '15 minutes') AS t
             WHERE NOT EXISTS (SELECT 1 FROM appointments a WHERE a.physician_id = v_visit.physician_id
                                  AND a.starts_at = t AT TIME ZONE v_zone AND a.status <> 'CANCELLED');
        END IF;
        CONTINUE WHEN v_start IS NULL;

        INSERT INTO appointments (id, patient_id, physician_id, starts_at, ends_at)
        VALUES (v_appointment, v_patient, v_visit.physician_id, v_start, v_start + interval '15 minutes');
        UPDATE appointments SET status = 'IN_EXAMINATION' WHERE id = v_appointment;
        INSERT INTO encounters (id, appointment_id, patient_id, physician_id, started_at)
        VALUES (v_encounter, v_appointment, v_patient, v_visit.physician_id, v_start);

        INSERT INTO lab_requests (id, encounter_id, patient_id, test_code, created_at)
        SELECT pg_temp.lab_demo_id('request:' || t.visit || ':' || t.code), v_encounter, v_patient, t.code, v_start + interval '5 minutes'
          FROM demo_lab_tests t WHERE t.visit = v_visit.key;
        UPDATE lab_requests l
           SET status = 'COMPLETED', result_value = t.value, result_note = t.note, unit = c.unit,
               reference_low = c.reference_low, reference_high = c.reference_high, resulted_by = c_technician,
               result_flag = CASE WHEN t.value < c.reference_low THEN 'LOW' WHEN t.value > c.reference_high THEN 'HIGH' ELSE 'NORMAL' END,
               completed_at = v_start + interval '35 minutes'
          FROM demo_lab_tests t JOIN lab_tests c ON c.code = t.code
         WHERE t.visit = v_visit.key AND t.value IS NOT NULL
           AND l.id = pg_temp.lab_demo_id('request:' || t.visit || ':' || t.code)
           AND EXISTS (SELECT 1 FROM staff_members s WHERE s.id = c_technician);

        IF NOT v_visit.is_open THEN
            INSERT INTO clinical_notes (encounter_id, patient_id, complaint, findings, diagnosis)
            VALUES (v_encounter, v_patient, v_visit.complaint, v_visit.findings, v_visit.diagnosis);
            UPDATE encounters SET status = 'COMPLETED', completed_at = v_start + interval '14 minutes' WHERE id = v_encounter;
            UPDATE appointments SET status = 'COMPLETED' WHERE id = v_appointment;
        END IF;
    END LOOP;
END
$$;

-- Ertelenmiş kontroller (V13) tetikleyiciler yeniden açılmadan önce burada sonuçlanır.
SET CONSTRAINTS ALL IMMEDIATE;
ALTER TABLE patients     ENABLE TRIGGER trg_40_patients_touch;
ALTER TABLE appointments ENABLE TRIGGER trg_20_appointments_slot_rules;
ALTER TABLE lab_requests ENABLE TRIGGER trg_40_lab_requests_touch;
ALTER TABLE lab_requests ENABLE TRIGGER trg_20_lab_requests_complete;

SELECT set_config('hms.trusted_op', '', true);
