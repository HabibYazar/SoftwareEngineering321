-- =============================================================================
-- HMS Community | Flyway yinelenebilir (repeatable) migration: demo hastane etkinliği
--
-- YALNIZCA YEREL DEMO İÇİNDİR (HMS_FLYWAY_LOCATIONS içinde classpath:db/seed). Üretim ve CI şeması bu veriyi
-- içermez. Amaç: gösterge paneli, yatak kapasitesi, harita, çalışma saatleri ve vardiya ekranlarının gerçek
-- sorgularla dolu görünmesi.
--
-- İçerik tamamen sentetiktir. Hasta adları uydurmadır; kimlik numaraları 0 ile başlar, yani gerçek bir TC kimlik
-- numarası olamaz; telefonlar 000 alan kodludur. Tarihler ilk çalıştırma gününe görelidir (geçmiş ve gelecek).
--
-- Yineleme güvenliği: kimlikler belirlenimcidir (md5). Var olan kayıt atlanır; hiçbir kayıt silinmez ve kullanıcının
-- eklediği vardiya, randevu veya yatışla çakışan demo satırı hiç eklenmez.
--
-- Vardiya senaryoları (note alanı "Demo:" ile başlar): sabah, akşam, gece (gece yarısını aşan), hafta sonu,
-- 24 saatlik nöbet ve 21 Aralık 2026 08:00 - 23 Aralık 2026 08:00 kesintisiz 48 saatlik nöbet (tek kayıt).
-- =============================================================================

SELECT set_config('hms.trusted_op', 'migration', true);

CREATE FUNCTION pg_temp.demo_id(p_key text) RETURNS uuid LANGUAGE sql IMMUTABLE AS $$
    SELECT overlay(overlay(md5('hms-demo:' || p_key) placing '4' from 13) placing '8' from 17)::uuid
$$;
-- 0..p_modulo-1 arasında belirlenimci sayı.
CREATE FUNCTION pg_temp.demo_pick(p_key text, p_modulo integer) RETURNS integer LANGUAGE sql IMMUTABLE AS $$
    SELECT (('x' || substr(md5('hms-pick:' || p_key), 1, 7))::bit(28)::integer) % p_modulo
$$;

-- Geçmiş tarihli demo satırları için, yalnızca bu işlem süresince: kayıt zamanını "şimdi" yapan tetikleyiciler ve
-- geçmişe randevu yasağı. İşlem sonunda yeniden açılır; hata olursa Flyway işlemi geri alır.
ALTER TABLE patients       DISABLE TRIGGER trg_40_patients_touch;
ALTER TABLE hospital_beds  DISABLE TRIGGER trg_40_hospital_beds_touch;
ALTER TABLE appointments   DISABLE TRIGGER trg_20_appointments_slot_rules;
ALTER TABLE lab_requests   DISABLE TRIGGER trg_40_lab_requests_touch;
ALTER TABLE lab_requests   DISABLE TRIGGER trg_20_lab_requests_complete;

-- Demo hekimleri: hesabı olmayanlar ve ".demo" hesaplı hekim.
CREATE TEMPORARY TABLE demo_doctors ON COMMIT DROP AS
SELECT d.id, d.department_id, d.department
FROM doctors d
WHERE NOT EXISTS (SELECT 1 FROM user_accounts a WHERE a.staff_member_id = d.id AND a.username NOT LIKE '%.demo');

-- -----------------------------------------------------------------------------
-- 1. Uzmanlık alanları (yalnızca boş olanlar)
-- -----------------------------------------------------------------------------
CREATE TEMPORARY TABLE demo_specialties (department text, names text[]) ON COMMIT DROP;
INSERT INTO demo_specialties VALUES
('Kardiyoloji',                   ARRAY['Kardiyoloji', 'Girişimsel Kardiyoloji', 'Elektrofizyoloji']),
('Nöroloji',                      ARRAY['Nöroloji', 'Epilepsi ve Uyku', 'İnme']),
('Genel Cerrahi',                 ARRAY['Genel Cerrahi', 'Gastroenteroloji Cerrahisi', 'Meme ve Endokrin Cerrahisi']),
('Ortopedi ve Travmatoloji',      ARRAY['Ortopedi ve Travmatoloji', 'El Cerrahisi', 'Artroskopik Cerrahi']),
('İç Hastalıkları',               ARRAY['İç Hastalıkları', 'Gastroenteroloji', 'Endokrinoloji', 'Nefroloji']),
('Göz Hastalıkları',              ARRAY['Göz Hastalıkları', 'Retina']),
('Çocuk Sağlığı ve Hastalıkları', ARRAY['Çocuk Sağlığı ve Hastalıkları', 'Neonatoloji', 'Çocuk Kardiyolojisi']),
('Acil Tıp',                      ARRAY['Acil Tıp']);

UPDATE staff_members s
   SET specialty = coalesce(x.names[1 + pg_temp.demo_pick('specialty:' || s.id, cardinality(x.names))], d.department)
  FROM demo_doctors d
  LEFT JOIN demo_specialties x ON x.department = d.department
 WHERE s.id = d.id AND s.specialty IS NULL;

-- -----------------------------------------------------------------------------
-- 2. Katlar, servisler, odalar ve yataklar
-- -----------------------------------------------------------------------------
INSERT INTO hospital_floors (id, building, name, level)
SELECT pg_temp.demo_id('floor:' || f.level), 'Ana Bina', f.name, f.level
FROM (VALUES (0, 'Zemin Kat'), (1, '1. Kat'), (2, '2. Kat')) AS f (level, name)
ON CONFLICT DO NOTHING;

INSERT INTO hospital_wards (id, name) VALUES
('5e0d0000-0000-4000-8000-000000000303', 'Demo Kardiyoloji Servisi'),
('5e0d0000-0000-4000-8000-000000000304', 'Demo Ortopedi Servisi'),
('5e0d0000-0000-4000-8000-000000000305', 'Demo Nöroloji Servisi'),
('5e0d0000-0000-4000-8000-000000000306', 'Demo Çocuk Servisi')
ON CONFLICT DO NOTHING;

CREATE TEMPORARY TABLE demo_wards ON COMMIT DROP AS
SELECT w.id, v.prefix, v.level, v.side, v.beds, f.id AS floor_id, d.id AS department_id
FROM (VALUES
    ('5e0d0000-0000-4000-8000-000000000301'::uuid, 'K', 0, 0, 8, 'İç Hastalıkları'),
    ('5e0d0000-0000-4000-8000-000000000302'::uuid, 'G', 0, 1, 8, 'Genel Cerrahi'),
    ('5e0d0000-0000-4000-8000-000000000303'::uuid, 'C', 1, 0, 8, 'Kardiyoloji'),
    ('5e0d0000-0000-4000-8000-000000000304'::uuid, 'O', 1, 1, 8, 'Ortopedi ve Travmatoloji'),
    ('5e0d0000-0000-4000-8000-000000000305'::uuid, 'N', 2, 0, 8, 'Nöroloji'),
    ('5e0d0000-0000-4000-8000-000000000306'::uuid, 'P', 2, 1, 8, 'Çocuk Sağlığı ve Hastalıkları')
) AS v (id, prefix, level, side, beds, department)
JOIN hospital_wards w ON w.id = v.id
JOIN hospital_floors f ON f.id = pg_temp.demo_id('floor:' || v.level)
LEFT JOIN departments d ON d.name = v.department;

UPDATE hospital_wards w SET department_id = d.department_id
  FROM demo_wards d WHERE w.id = d.id AND w.department_id IS NULL AND d.department_id IS NOT NULL;

INSERT INTO hospital_rooms (id, ward_id, floor_id, number)
SELECT pg_temp.demo_id('room:' || w.prefix || n), w.id, w.floor_id, w.prefix || (100 * (w.level + 1) + n)
FROM demo_wards w CROSS JOIN generate_series(1, 4) AS n
WHERE NOT EXISTS (SELECT 1 FROM hospital_rooms r
                  WHERE r.id = pg_temp.demo_id('room:' || w.prefix || n)
                     OR (r.floor_id = w.floor_id AND r.number = w.prefix || (100 * (w.level + 1) + n)));

INSERT INTO hospital_beds (id, ward_id, label, created_at)
SELECT pg_temp.demo_id('bed:' || w.prefix || n), w.id, w.prefix || '-' || lpad(n::text, 2, '0'), now() - interval '120 days'
FROM demo_wards w CROSS JOIN LATERAL generate_series(1, w.beds) AS n
ON CONFLICT DO NOTHING;

-- US-22 seed'inin iki yatağı yatış kaydı olmadan dolu görünüyordu; aşağıda demo yatışı alırlar.
UPDATE hospital_beds b SET status = 'AVAILABLE'
 WHERE b.id IN ('5e0d0000-0000-4000-8000-000000000311', '5e0d0000-0000-4000-8000-000000000321')
   AND b.status = 'OCCUPIED' AND NOT EXISTS (SELECT 1 FROM admissions a WHERE a.bed_id = b.id);
UPDATE hospital_beds b SET created_at = now() - interval '120 days'
 WHERE b.id::text LIKE '5e0d0000-0000-4000-8000-0000000003__' AND b.created_at > now() - interval '120 days'
   AND NOT EXISTS (SELECT 1 FROM admissions a WHERE a.bed_id = b.id);

CREATE TEMPORARY TABLE demo_beds ON COMMIT DROP AS
SELECT b.id, w.id AS ward_id, w.prefix, w.side, w.floor_id, right(b.label, 2)::integer AS n,
       row_number() OVER (ORDER BY w.prefix, b.label)::integer AS seq
FROM demo_wards w JOIN hospital_beds b ON b.ward_id = w.id AND b.label ~ ('^' || w.prefix || '-0[1-8]$');

UPDATE hospital_beds b SET room_id = r.id
  FROM demo_beds d JOIN hospital_rooms r ON r.id = pg_temp.demo_id('room:' || d.prefix || ((d.n + 1) / 2))
 WHERE b.id = d.id AND b.room_id IS NULL AND r.ward_id = b.ward_id;

-- Harita yalnızca boş katlara çizilir; kullanıcının düzenlediği kat değişmez.
CREATE TEMPORARY TABLE demo_floors ON COMMIT DROP AS
SELECT DISTINCT w.floor_id FROM demo_wards w
WHERE NOT EXISTS (SELECT 1 FROM facility_map_elements e WHERE e.floor_id = w.floor_id);

-- V26: servis alanları mantıksal bölge (ZONE), koridor ve banko fiziksel alandır (SPACE).
INSERT INTO facility_map_elements (id, floor_id, element_type, category, ward_id, x, y, width, height, z_index)
SELECT pg_temp.demo_id('map:ward:' || w.prefix), w.floor_id, 'ZONE', 'WARD', w.id, 1, 1 + 20 * w.side, 62, 14, 0
FROM demo_wards w JOIN demo_floors f ON f.floor_id = w.floor_id;

INSERT INTO facility_map_elements (id, floor_id, element_type, category, label, x, y, width, height, z_index)
SELECT pg_temp.demo_id('map:corridor:' || f.floor_id), f.floor_id, 'SPACE', 'CORRIDOR', 'Koridor', 1, 16, 62, 4, 0 FROM demo_floors f
UNION ALL
SELECT pg_temp.demo_id('map:desk:' || f.floor_id), f.floor_id, 'SPACE', 'OFFICE', 'Hemşire Bankosu', 27, 17, 10, 2, 1 FROM demo_floors f;

INSERT INTO facility_map_elements (id, floor_id, element_type, label, ward_id, room_id, x, y, width, height, z_index)
SELECT r.id, w.floor_id, 'ROOM', r.number, w.id, r.id, 2 + 15 * (n - 1), 3 + 20 * w.side, 14, 11, 1
FROM demo_wards w JOIN demo_floors f ON f.floor_id = w.floor_id
CROSS JOIN generate_series(1, 4) AS n
JOIN hospital_rooms r ON r.id = pg_temp.demo_id('room:' || w.prefix || n);

INSERT INTO facility_map_elements (id, floor_id, element_type, ward_id, bed_id, x, y, width, height, z_index)
SELECT pg_temp.demo_id('map:bed:' || d.id), d.floor_id, 'BED', d.ward_id, d.id,
       3 + 15 * ((d.n + 1) / 2 - 1) + 6 * ((d.n + 1) % 2), 7 + 20 * d.side, 5, 5, 2
FROM demo_beds d JOIN demo_floors f ON f.floor_id = d.floor_id
ON CONFLICT DO NOTHING;

UPDATE hospital_floors f SET element_count = (SELECT count(*) FROM facility_map_elements e WHERE e.floor_id = f.id)
 WHERE f.id IN (SELECT floor_id FROM demo_floors);

-- -----------------------------------------------------------------------------
-- 3. Sentetik hastalar
-- -----------------------------------------------------------------------------
INSERT INTO patients (id, national_id, first_name, last_name, date_of_birth, gender, phone, address, condition_level, created_at)
SELECT pg_temp.demo_id('patient:' || n), '000' || lpad((10000000 + n * 7919)::text, 8, '0'),
       (ARRAY['Ada', 'Bora', 'Ceren', 'Doruk', 'Ela', 'Ferit', 'Gökçe', 'Halil', 'Ilgaz', 'Jale', 'Kaan', 'Lale',
              'Mert', 'Naz', 'Ozan', 'Pelin', 'Rüzgâr', 'Sıla', 'Toprak', 'Ülkü'])[1 + n % 20],
       (ARRAY['Örnekay', 'Denemer', 'Kurgutay', 'Taslakan', 'Modelen', 'Sentetiker', 'Prototipay', 'Numunecan',
              'Sanalbaş', 'Temsiler', 'Varsayan'])[1 + n % 11],
       DATE '1941-03-05' + (n * 281) % 29500,
       CASE n % 2 WHEN 0 THEN 'Female' ELSE 'Male' END,
       '+90 000 000 ' || lpad((n / 100)::text, 2, '0') || ' ' || lpad((n % 100)::text, 2, '0'),
       'Demo Mahallesi, Sentetik Sokak No: ' || n, (ARRAY['MILD', 'MODERATE', 'MILD', 'ADVANCED'])[1 + n % 4],
       now() - make_interval(days => pg_temp.demo_pick('registered:' || n, 75), hours => pg_temp.demo_pick('hour:' || n, 8))
FROM generate_series(1, 150) AS n
ON CONFLICT DO NOTHING;

-- İleri düzey hastada yakın bilgisi zorunludur (US-08).
INSERT INTO patient_relatives (patient_id, full_name, relationship, phone)
SELECT p.id, 'Yakın ' || p.last_name, 'Sibling', '+90 000 000 99 ' || lpad((n % 100)::text, 2, '0')
FROM generate_series(1, 150) AS n JOIN patients p ON p.id = pg_temp.demo_id('patient:' || n)
WHERE p.condition_level = 'ADVANCED' AND NOT EXISTS (SELECT 1 FROM patient_relatives r WHERE r.patient_id = p.id);

-- -----------------------------------------------------------------------------
-- 4. Vardiyalar: geçmiş 28 gün ve gelecek 28 gün
-- -----------------------------------------------------------------------------
DO $$
DECLARE
    v_zone  text := hms_hospital_time_zone();
    v_today date := (now() AT TIME ZONE v_zone)::date;
    v_shift record;
BEGIN
    FOR v_shift IN
        WITH staff AS (
            SELECT d.id,
                   row_number() OVER (PARTITION BY d.department_id ORDER BY d.id)::integer - 1 AS rank,
                   count(*) OVER (PARTITION BY d.department_id)::integer AS size,
                   row_number() OVER (ORDER BY d.department_id, d.id)::integer - 1 AS overall
            FROM demo_doctors d
        ), days AS (
            SELECT v_today + n AS day, n + 28 AS n, extract(isodow FROM v_today + n)::integer AS dow
            FROM generate_series(-28, 28) AS n
        ), planned AS (
            -- 48 saatlik kesintisiz nöbet: sabit tarihli tek kayıt.
            SELECT s.id, 'ON_CALL' AS type, timestamp '2026-12-21 08:00' AS starts, timestamp '2026-12-23 08:00' AS ends,
                   'Demo: 48-hour continuous on-call duty' AS note, 0 AS priority
            FROM staff s WHERE s.overall = 0
            UNION ALL
            -- doctor.demo hafta sonları da görevlidir: gösterim hafta sonuna gelse de hekim ekranı boş kalmaz.
            SELECT s.id, 'DAY', d.day + time '09:00', d.day + time '17:00', 'Demo: weekend shift', 0
            FROM staff s JOIN days d ON d.dow > 5
            WHERE s.id = '5e0d0000-0000-4000-8000-000000000302'
            UNION ALL
            SELECT s.id, 'NIGHT', d.day + time '20:00', d.day + 1 + time '08:00', 'Demo: overnight shift', 1
            FROM staff s JOIN days d ON s.rank = d.n % s.size AND (s.size > 3 OR d.n % 3 = 0)
            UNION ALL
            SELECT s.id, 'DAY', d.day + time '16:00', d.day + 1 + time '00:00', 'Demo: evening shift', 2
            FROM staff s JOIN days d ON s.rank = (d.n + 2) % s.size AND s.size > 3 AND d.dow <= 5 AND d.n % 2 = 0
            UNION ALL
            SELECT s.id, 'DAY', d.day + time '07:00', d.day + time '15:00', 'Demo: morning shift', 3
            FROM staff s JOIN days d ON s.rank = (d.n + 3) % s.size AND s.size > 3 AND d.dow <= 5 AND d.n % 2 = 1
            UNION ALL
            SELECT s.id, 'DAY', d.day + time '09:00', d.day + time '17:00', 'Demo: weekend shift', 4
            FROM staff s JOIN days d ON s.rank = (d.n + 1) % s.size AND d.dow > 5
            UNION ALL
            SELECT s.id, 'ON_CALL', d.day + time '08:00', d.day + 1 + time '08:00', 'Demo: 24-hour on-call duty', 5
            FROM staff s JOIN days d ON s.overall % 11 = (d.n / 7) % 11 AND d.dow = 6
        )
        SELECT pg_temp.demo_id('shift:' || p.id || ':' || p.type || ':' || p.starts) AS shift_id, p.*,
               p.starts AT TIME ZONE v_zone AS starts_at, p.ends AT TIME ZONE v_zone AS ends_at
        FROM planned p ORDER BY p.priority, p.starts, p.id
    LOOP
        INSERT INTO physician_shifts (id, staff_member_id, shift_type, starts_at, ends_at, note)
        SELECT v_shift.shift_id, v_shift.id, v_shift.type, v_shift.starts_at, v_shift.ends_at, v_shift.note
        WHERE NOT EXISTS (SELECT 1 FROM physician_shifts x
                          WHERE x.id = v_shift.shift_id
                             OR (x.staff_member_id = v_shift.id AND x.starts_at < v_shift.ends_at AND v_shift.starts_at < x.ends_at));
    END LOOP;
END
$$;

-- -----------------------------------------------------------------------------
-- 5. Randevular, muayeneler ve laboratuvar istekleri
-- -----------------------------------------------------------------------------
-- Hafta içi herkes, hafta sonu yalnızca çalışanlar randevu alır: Acil Tıp (her gün çalışır) ve hafta sonu vardiyası
-- olan hekimler. doctor.demo'nun günlük listesi, hekim ekranları gösterilebilsin diye daha doludur.
CREATE TEMPORARY TABLE demo_appointments ON COMMIT DROP AS
WITH candidates AS (
    SELECT d.id AS physician_id, x.day, g.slot,
           (x.day + time '09:00' + make_interval(mins => g.slot * 15)) AT TIME ZONE hms_hospital_time_zone() AS starts_at,
           d.id || ':' || x.day || ':' || g.slot AS key
    FROM demo_doctors d
    CROSS JOIN LATERAL (SELECT (now() AT TIME ZONE hms_hospital_time_zone())::date + n AS day
                        FROM generate_series(-30, 14) AS n) AS x
    CROSS JOIN generate_series(0, 31) AS g (slot)
    WHERE g.slot NOT BETWEEN 12 AND 15
      AND pg_temp.demo_pick('slot:' || d.id || ':' || x.day || ':' || g.slot, 1000)
          < CASE WHEN d.id = '5e0d0000-0000-4000-8000-000000000302' THEN 180
                 WHEN extract(isodow FROM x.day) > 5 THEN 50
                 ELSE 14 + 10 * pg_temp.demo_pick('load:' || d.department_id, 3) + CASE WHEN extract(isodow FROM x.day) = 1 THEN 10 ELSE 0 END END
)
SELECT pg_temp.demo_id('appointment:' || c.key) AS id, pg_temp.demo_id('encounter:' || c.key) AS encounter_id,
       pg_temp.demo_id('patient:' || (1 + pg_temp.demo_pick('patient:' || c.key, 150))) AS patient_id,
       c.physician_id, c.starts_at, c.key,
       CASE WHEN pg_temp.demo_pick('cancel:' || c.key, 100) < 11 THEN 'CANCELLED'
            WHEN c.starts_at + interval '15 minutes' <= now() THEN 'COMPLETED'
            WHEN c.starts_at <= now() THEN 'IN_EXAMINATION'
            ELSE 'SCHEDULED' END AS target
FROM candidates c
WHERE EXISTS (SELECT 1 FROM physician_working_hours w
              WHERE w.staff_member_id = c.physician_id AND w.day_of_week = extract(isodow FROM c.day)
                AND w.starts_at <= time '09:00' + make_interval(mins => c.slot * 15)
                AND w.ends_at >= time '09:15' + make_interval(mins => c.slot * 15))
   OR EXISTS (SELECT 1 FROM physician_shifts s
              WHERE s.staff_member_id = c.physician_id AND s.shift_type = 'DAY' AND s.note = 'Demo: weekend shift'
                AND s.starts_at <= c.starts_at AND s.ends_at >= c.starts_at + interval '15 minutes');

-- Aynı hastaya aynı saatte iki aday düşerse biri baştan elenir; yoksa ilki iptal edilince ikincisi sonraki çalıştırmada eklenirdi.
DELETE FROM demo_appointments d
 WHERE EXISTS (SELECT 1 FROM demo_appointments o WHERE o.patient_id = d.patient_id AND o.starts_at = d.starts_at AND o.id < d.id);

DELETE FROM demo_appointments d
 WHERE EXISTS (SELECT 1 FROM appointments a WHERE a.id = d.id)
    OR NOT EXISTS (SELECT 1 FROM patients p WHERE p.id = d.patient_id);

INSERT INTO appointments (id, patient_id, physician_id, starts_at, ends_at)
SELECT id, patient_id, physician_id, starts_at, starts_at + interval '15 minutes' FROM demo_appointments
ON CONFLICT DO NOTHING;
DELETE FROM demo_appointments d WHERE NOT EXISTS (SELECT 1 FROM appointments a WHERE a.id = d.id);

UPDATE appointments a SET status = 'CANCELLED' FROM demo_appointments d WHERE a.id = d.id AND d.target = 'CANCELLED';
UPDATE appointments a SET status = 'IN_EXAMINATION'
  FROM demo_appointments d WHERE a.id = d.id AND d.target IN ('IN_EXAMINATION', 'COMPLETED');

INSERT INTO encounters (id, appointment_id, patient_id, physician_id, started_at)
SELECT d.encounter_id, d.id, d.patient_id, d.physician_id, d.starts_at
FROM demo_appointments d WHERE d.target IN ('IN_EXAMINATION', 'COMPLETED');

INSERT INTO clinical_notes (encounter_id, patient_id, complaint, findings, diagnosis)
SELECT d.encounter_id, d.patient_id, 'Demo şikâyet kaydı', 'Demo muayene bulgusu', 'Demo tanı'
FROM demo_appointments d WHERE d.target = 'COMPLETED';

INSERT INTO lab_requests (id, encounter_id, patient_id, test_code, created_at)
SELECT pg_temp.demo_id('lab:' || d.key || ':' || t.code), d.encounter_id, d.patient_id, t.code, d.starts_at + interval '10 minutes'
FROM demo_appointments d
CROSS JOIN LATERAL (SELECT code FROM lab_tests ORDER BY md5(d.key || code) LIMIT 1 + pg_temp.demo_pick('tests:' || d.key, 2)) AS t
WHERE d.target = 'COMPLETED' AND pg_temp.demo_pick('lab:' || d.key, 100) < 45;

-- Eski istekler sonuçlanır; son üç günün bir bölümü beklemede kalır. İşaret katalog aralığından hesaplanır.
DO $$
DECLARE
    v_lab record;
BEGIN
    FOR v_lab IN
        SELECT l.id, t.unit, t.reference_low AS low, t.reference_high AS high, l.created_at,
               round(greatest(0, t.reference_low + (t.reference_high - t.reference_low)
                   * (pg_temp.demo_pick('value:' || l.id, 160) - 30) / 100.0), 2) AS value
        FROM lab_requests l
        JOIN demo_appointments d ON d.encounter_id = l.encounter_id
        JOIN lab_tests t ON t.code = l.test_code
        WHERE l.status = 'REQUESTED'
          AND EXISTS (SELECT 1 FROM staff_members s WHERE s.id = '5e0d0000-0000-4000-8000-000000000305')
          AND (l.created_at < now() - interval '4 days' OR pg_temp.demo_pick('pending:' || l.id, 100) < 55)
          AND l.created_at < now() - interval '6 hours'
    LOOP
        UPDATE lab_requests
           SET status = 'COMPLETED', result_value = v_lab.value, unit = v_lab.unit, reference_low = v_lab.low,
               reference_high = v_lab.high, resulted_by = '5e0d0000-0000-4000-8000-000000000305',
               result_flag = CASE WHEN v_lab.value < v_lab.low THEN 'LOW' WHEN v_lab.value > v_lab.high THEN 'HIGH' ELSE 'NORMAL' END,
               completed_at = v_lab.created_at + make_interval(mins => 45 + pg_temp.demo_pick('turnaround:' || v_lab.id, 300))
         WHERE id = v_lab.id;
    END LOOP;
END
$$;

UPDATE encounters e SET status = 'COMPLETED',
       completed_at = e.started_at + make_interval(mins => 8 + pg_temp.demo_pick('visit:' || e.id, 7))
  FROM demo_appointments d WHERE e.id = d.encounter_id AND d.target = 'COMPLETED';
UPDATE appointments a SET status = 'COMPLETED' FROM demo_appointments d WHERE a.id = d.id AND d.target = 'COMPLETED';

-- -----------------------------------------------------------------------------
-- 6. Yatışlar: her yatak kendi iki demo hastasını art arda ağırlar; bir bölümü hâlâ yatar
-- -----------------------------------------------------------------------------
DO $$
DECLARE
    v_nurse   uuid := '5e0d0000-0000-4000-8000-000000000303';
    v_bed     record;
    v_stay    integer;
    v_from    timestamptz;
    v_until   timestamptz;
    v_patient uuid;
    v_id      uuid;
    v_open    boolean;
BEGIN
    IF NOT EXISTS (SELECT 1 FROM staff_members WHERE id = v_nurse) THEN
        RETURN;
    END IF;
    FOR v_bed IN SELECT * FROM demo_beds ORDER BY seq LOOP
        CONTINUE WHEN EXISTS (SELECT 1 FROM admissions a WHERE a.bed_id = v_bed.id)
                   OR (SELECT status FROM hospital_beds WHERE id = v_bed.id) <> 'AVAILABLE';
        v_from := date_trunc('day', now()) - interval '58 days'
                  + make_interval(days => pg_temp.demo_pick('first:' || v_bed.id, 6), hours => 7 + pg_temp.demo_pick('at:' || v_bed.id, 8));
        v_open := false;
        FOR v_stay IN 0..40 LOOP
            EXIT WHEN v_from > now() - interval '3 hours';
            v_until := v_from + make_interval(days => 1 + pg_temp.demo_pick('stay:' || v_bed.id || v_stay, 7),
                                              hours => 1 + pg_temp.demo_pick('out:' || v_bed.id || v_stay, 6));
            v_patient := pg_temp.demo_id('patient:' || (v_bed.seq * 2 - v_stay % 2));
            v_id := pg_temp.demo_id('admission:' || v_bed.id || ':' || v_stay);
            EXIT WHEN NOT EXISTS (SELECT 1 FROM patients p WHERE p.id = v_patient)
                   OR EXISTS (SELECT 1 FROM admissions a WHERE a.patient_id = v_patient AND a.discharged_at IS NULL);
            INSERT INTO admissions (id, patient_id, bed_id, admitted_at, admitted_by) VALUES (v_id, v_patient, v_bed.id, v_from, v_nurse);
            IF v_until >= now() THEN
                v_open := true;
                EXIT;
            END IF;
            UPDATE admissions SET discharged_at = v_until, discharged_by = v_nurse WHERE id = v_id;
            UPDATE hospital_beds SET status = 'AVAILABLE' WHERE id = v_bed.id;
            v_from := v_until + make_interval(hours => 5 + pg_temp.demo_pick('gap:' || v_bed.id || v_stay, 60));
        END LOOP;
        -- Boş kalan yataklardan bazıları temizlikte veya bakımdadır.
        IF NOT v_open THEN
            IF v_bed.seq % 6 = 1 THEN
                UPDATE hospital_beds SET status = 'OUT_OF_SERVICE', status_reason = 'Demo: planned maintenance' WHERE id = v_bed.id;
            ELSIF v_bed.seq % 3 = 0 THEN
                UPDATE hospital_beds SET status = 'CLEANING' WHERE id = v_bed.id;
            END IF;
        END IF;
    END LOOP;
END
$$;

-- Ertelenmiş kontroller (V13) tetikleyiciler yeniden açılmadan önce burada sonuçlanır.
SET CONSTRAINTS ALL IMMEDIATE;
ALTER TABLE patients       ENABLE TRIGGER trg_40_patients_touch;
ALTER TABLE hospital_beds  ENABLE TRIGGER trg_40_hospital_beds_touch;
ALTER TABLE appointments   ENABLE TRIGGER trg_20_appointments_slot_rules;
ALTER TABLE lab_requests   ENABLE TRIGGER trg_40_lab_requests_touch;
ALTER TABLE lab_requests   ENABLE TRIGGER trg_20_lab_requests_complete;

SELECT set_config('hms.trusted_op', '', true);
