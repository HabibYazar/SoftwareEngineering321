-- =============================================================================
-- HMS Community | Flyway yinelenebilir (repeatable) migration: hasta dosyası demo kayıtları
--
-- YALNIZCA YEREL DEMO İÇİNDİR (HMS_FLYWAY_LOCATIONS içinde classpath:db/seed). Diğer demo dosyalarının boş bıraktığı
-- bölümleri doldurur:
--   US-17.2 / US-17.3  tıbbi geçmiş, alerjiler, ilaçlar ve tıbbi raporlar (üç rapor örnek PDF taşır)
--   US-23 (V31)        yatış nedeni, sorumlu hekim ve taburcu özeti
--   US-24 (V30)        bakımdaki yatağın sorumlusu ve tahmini bitiş tarihi
-- Hastaların beşte birinin dosyası bilerek boştur: ekranda "alerji durumu bilinmiyor" hâli de görülebilir.
--
-- Dosya adı sırası önemlidir: hastaları ve muayeneleri us99_demo_hospital_activity ile us99_demo_laboratory üretir.
-- İçerik sentetiktir ve tıbbi öneri değildir. Yineleme güvenliği: tıbbi geçmişi olan hastanın dosyasına, dolu yatış
-- bilgisine ve bakım planına dokunulmaz; hiçbir kayıt silinmez.
-- =============================================================================

SELECT set_config('hms.trusted_op', 'migration', true);

-- us99_demo_hospital_activity ile aynı belirlenimci kimlik ve seçim yöntemi.
CREATE OR REPLACE FUNCTION pg_temp.demo_id(p_key text) RETURNS uuid LANGUAGE sql IMMUTABLE AS $$
    SELECT overlay(overlay(md5('hms-demo:' || p_key) placing '4' from 13) placing '8' from 17)::uuid
$$;
CREATE OR REPLACE FUNCTION pg_temp.demo_pick(p_key text, p_modulo integer) RETURNS integer LANGUAGE sql IMMUTABLE AS $$
    SELECT (('x' || substr(md5('hms-pick:' || p_key), 1, 7))::bit(28)::integer) % p_modulo
$$;
CREATE OR REPLACE FUNCTION pg_temp.lab_demo_id(p_key text) RETURNS uuid LANGUAGE sql IMMUTABLE AS $$
    SELECT overlay(overlay(md5('hms-demo-lab:' || p_key) placing '4' from 13) placing '8' from 17)::uuid
$$;

-- -----------------------------------------------------------------------------
-- 1. Hasta profilleri: birbiriyle uyumlu hastalık, ameliyat, alerji ve ilaçlar
-- -----------------------------------------------------------------------------
CREATE TEMPORARY TABLE demo_profiles (key text, min_age integer, max_age integer, gender text) ON COMMIT DROP;
INSERT INTO demo_profiles VALUES
('hypertension', 45, 120, NULL), ('diabetes', 40, 120, NULL), ('heart', 60, 120, NULL), ('copd', 55, 120, NULL),
('reflux', 25, 90, NULL), ('thyroid', 20, 90, NULL), ('migraine', 15, 60, NULL), ('asthma', 5, 60, NULL),
('anemia', 16, 50, 'Female'), ('healthy', 16, 50, NULL), ('child', 0, 15, NULL),
('kidney', 200, 200, NULL);   -- yalnızca laboratuvar demosundaki hastaya elle atanır

CREATE TEMPORARY TABLE demo_profile_entries (profile text, category text, description text) ON COMMIT DROP;
INSERT INTO demo_profile_entries VALUES
('hypertension', 'CHRONIC_CONDITION', 'Hipertansiyon'), ('hypertension', 'PAST_ILLNESS', 'Zatürre (2019)'), ('hypertension', 'SURGERY', 'Safra kesesi ameliyatı (2015)'),
('diabetes', 'CHRONIC_CONDITION', 'Tip 2 diyabet'), ('diabetes', 'CHRONIC_CONDITION', 'Kolesterol yüksekliği'), ('diabetes', 'PAST_ILLNESS', 'Zona (2020)'), ('diabetes', 'SURGERY', 'Katarakt ameliyatı (2021)'),
('heart', 'CHRONIC_CONDITION', 'Koroner arter hastalığı'), ('heart', 'CHRONIC_CONDITION', 'Hipertansiyon'), ('heart', 'PAST_ILLNESS', 'Kalp krizi (2018)'), ('heart', 'SURGERY', 'Koroner baypas ameliyatı (2018)'),
('copd', 'CHRONIC_CONDITION', 'KOAH'), ('copd', 'PAST_ILLNESS', 'Zatürre (2022)'),
('reflux', 'CHRONIC_CONDITION', 'Reflü'), ('reflux', 'PAST_ILLNESS', 'Mide ülseri (2017)'), ('reflux', 'SURGERY', 'Kasık fıtığı ameliyatı (2020)'),
('thyroid', 'CHRONIC_CONDITION', 'Hipotiroidi'), ('thyroid', 'PAST_ILLNESS', 'Tiroidit (2016)'),
('migraine', 'CHRONIC_CONDITION', 'Migren'), ('migraine', 'PAST_ILLNESS', 'Sinüzit (2023)'),
('asthma', 'CHRONIC_CONDITION', 'Astım'), ('asthma', 'PAST_ILLNESS', 'Bronşit (2021)'),
('anemia', 'CHRONIC_CONDITION', 'Demir eksikliği anemisi'), ('anemia', 'PAST_ILLNESS', 'İdrar yolu enfeksiyonu (2024)'),
('healthy', 'PAST_ILLNESS', 'COVID-19 (2021)'), ('healthy', 'SURGERY', 'Apandisit ameliyatı (2014)'),
('child', 'PAST_ILLNESS', 'Suçiçeği'), ('child', 'SURGERY', 'Bademcik ameliyatı'),
('kidney', 'CHRONIC_CONDITION', 'Kronik böbrek hastalığı'), ('kidney', 'CHRONIC_CONDITION', 'Hipertansiyon'), ('kidney', 'PAST_ILLNESS', 'Böbrek taşı (2012)');

-- Alerji seçimi profildeki ilaçlarla çelişmez.
CREATE TEMPORARY TABLE demo_profile_allergies (profile text, type text, substance text, notes text) ON COMMIT DROP;
INSERT INTO demo_profile_allergies VALUES
('hypertension', 'DRUG', 'Penisilin', 'Ciltte yaygın döküntü'), ('diabetes', 'DRUG', 'Sülfonamid', 'Kaşıntı ve kızarıklık'),
('heart', 'OTHER', 'İyotlu kontrast madde', 'Görüntüleme öncesi bilgi verilmeli'), ('copd', 'OTHER', 'Polen', 'Mevsimsel nefes darlığı'),
('reflux', 'FOOD', 'Deniz ürünleri', 'Dudakta şişme'), ('thyroid', 'OTHER', 'Lateks', NULL), ('migraine', 'FOOD', 'Fıstık', 'Kurdeşen'),
('asthma', 'OTHER', 'Ev tozu akarı', 'Hapşırma ve hırıltı'), ('anemia', 'DRUG', 'Penisilin', 'Döküntü'), ('healthy', 'OTHER', 'Arı sokması', 'Yaygın şişlik'),
('child', 'FOOD', 'Yumurta', 'Karın ağrısı ve kızarıklık'), ('kidney', 'DRUG', 'Penisilin', 'Döküntü');

-- ended NULL ise ilaç hâlâ kullanılıyor; günler bugünden geriye doğrudur.
CREATE TEMPORARY TABLE demo_profile_medications (profile text, name text, dosage text, started integer, ended integer, notes text) ON COMMIT DROP;
INSERT INTO demo_profile_medications VALUES
('hypertension', 'Amlodipin', '5 mg, günde 1 kez', 620, NULL, 'Sabah alınır'), ('hypertension', 'Ramipril', '2,5 mg, günde 1 kez', 900, 621, 'Öksürük nedeniyle bırakıldı'),
('diabetes', 'Metformin', '1000 mg, günde 2 kez', 1100, NULL, 'Yemekle birlikte'), ('diabetes', 'Atorvastatin', '20 mg, günde 1 kez', 400, NULL, 'Akşam alınır'),
('heart', 'Asetilsalisilik asit', '100 mg, günde 1 kez', 1500, NULL, 'Tok karnına'), ('heart', 'Metoprolol', '50 mg, günde 1 kez', 1500, NULL, NULL),
('copd', 'Tiotropyum', '18 mcg inhaler, günde 1 kez', 700, NULL, NULL), ('copd', 'Prednizolon', '40 mg, 5 gün', 95, 90, 'Alevlenme tedavisi'),
('reflux', 'Pantoprazol', '40 mg, günde 1 kez', 45, NULL, 'Kahvaltıdan 30 dakika önce'), ('reflux', 'Amoksisilin', '1000 mg, günde 2 kez', 70, 56, '14 günlük tedavi tamamlandı'),
('thyroid', 'Levotiroksin', '50 mcg, günde 1 kez', 830, NULL, 'Aç karnına'),
('migraine', 'Parasetamol', '500 mg, gerektiğinde', 200, NULL, 'Günde en çok 4 tablet'), ('migraine', 'Propranolol', '40 mg, günde 2 kez', 300, 120, NULL),
('asthma', 'Salbutamol', '100 mcg inhaler, gerektiğinde', 360, NULL, 'Egzersizden önce kullanılabilir'), ('asthma', 'Budesonid', '200 mcg inhaler, günde 2 kez', 360, NULL, NULL),
('anemia', 'Demir sülfat', '80 mg, günde 1 kez', 60, NULL, 'C vitaminiyle birlikte'),
('healthy', 'İbuprofen', '400 mg, gerektiğinde', 40, 33, NULL), ('child', 'Parasetamol şurup', '120 mg/5 ml, gerektiğinde', 25, 21, 'Ateş için'),
('kidney', 'Amlodipin', '10 mg, günde 1 kez', 800, NULL, NULL), ('kidney', 'Furosemid', '40 mg, günde 1 kez', 150, NULL, 'Sabah alınır');

-- -----------------------------------------------------------------------------
-- 2. Tıbbi geçmiş, alerjiler ve ilaçlar: yalnızca dosyası hiç açılmamış demo hastaları
-- -----------------------------------------------------------------------------
CREATE TEMPORARY TABLE demo_files ON COMMIT DROP AS
SELECT p.id AS patient_id, chosen.key AS profile, false AS from_laboratory
FROM generate_series(1, 150) AS n
JOIN patients p ON p.id = pg_temp.demo_id('patient:' || n)
CROSS JOIN LATERAL (SELECT f.key FROM demo_profiles f
                    WHERE extract(year FROM age(p.date_of_birth)) BETWEEN f.min_age AND f.max_age
                      AND (f.gender IS NULL OR f.gender = p.gender)
                    ORDER BY md5(p.id::text || f.key) LIMIT 1) AS chosen
WHERE pg_temp.demo_pick('file:' || p.id, 5) > 0
UNION ALL
SELECT p.id, v.profile, true
FROM (VALUES ('diabetes', 'diabetes'), ('anemia', 'anemia'), ('checkup', 'healthy'), ('kidney', 'kidney'),
             ('fever', 'migraine'), ('abdomen', 'reflux')) AS v (patient, profile)
JOIN patients p ON p.id = pg_temp.lab_demo_id('patient:' || v.patient);

DELETE FROM demo_files f WHERE EXISTS (SELECT 1 FROM patient_medical_histories h WHERE h.patient_id = f.patient_id);

INSERT INTO patient_medical_histories (patient_id) SELECT f.patient_id FROM demo_files f;

INSERT INTO medical_history_entries (id, patient_id, category, description)
SELECT pg_temp.demo_id('history:' || f.patient_id || ':' || e.description), f.patient_id, e.category, e.description
FROM demo_files f JOIN demo_profile_entries e ON e.profile = f.profile
WHERE f.from_laboratory OR e.category = 'CHRONIC_CONDITION' OR pg_temp.demo_pick('entry:' || f.patient_id || e.category, 100) < 60;

INSERT INTO patient_allergies (id, patient_id, type, substance, notes)
SELECT pg_temp.demo_id('allergy:' || f.patient_id || ':' || a.substance), f.patient_id, a.type, a.substance, a.notes
FROM demo_files f JOIN demo_profile_allergies a ON a.profile = f.profile
WHERE f.from_laboratory OR pg_temp.demo_pick('allergy:' || f.patient_id, 100) < 45;

INSERT INTO patient_medications (id, patient_id, name, dosage, start_date, end_date, notes)
SELECT pg_temp.demo_id('medication:' || f.patient_id || ':' || m.name), f.patient_id, m.name, m.dosage,
       t.today - m.started, t.today - m.ended, m.notes
FROM demo_files f
JOIN demo_profile_medications m ON m.profile = f.profile
CROSS JOIN (SELECT (now() AT TIME ZONE hms_hospital_time_zone())::date AS today) AS t
WHERE NOT EXISTS (SELECT 1 FROM patient_medications x WHERE x.id = pg_temp.demo_id('medication:' || f.patient_id || ':' || m.name));

-- -----------------------------------------------------------------------------
-- 3. Tıbbi raporlar: tamamlanan demo muayenelerinin bir bölümü; yazar muayeneyi yapan hekimdir
-- -----------------------------------------------------------------------------
CREATE TEMPORARY TABLE demo_reports ON COMMIT DROP AS
SELECT pg_temp.demo_id('report:' || e.id) AS id, e.patient_id, e.physician_id AS author_id, r.type, r.title, r.content,
       (e.completed_at AT TIME ZONE hms_hospital_time_zone())::date AS report_date, false AS with_file
FROM encounters e
JOIN patients p ON p.id = e.patient_id AND p.national_id LIKE '000%'
JOIN appointments a ON a.id = e.appointment_id
JOIN (VALUES
    (0, 'SICK_LEAVE', 'İstirahat raporu', 'Demo: Hastanın muayene tarihinden başlayarak 3 gün istirahat etmesi uygundur.'),
    (1, 'HEALTH',     'Sağlık durum raporu', 'Demo: Yapılan muayenede günlük etkinliklerine engel bir durum saptanmamıştır.'),
    (2, 'OTHER',      'Kontrol ve izlem notu', 'Demo: Tedaviye devam edilmesi ve bir ay sonra kontrole gelinmesi önerildi.')
) AS r (kind, type, title, content) ON r.kind = pg_temp.demo_pick('kind:' || e.id, 3)
WHERE e.status = 'COMPLETED' AND pg_temp.demo_pick('report:' || e.id, 100) < 9
UNION ALL
SELECT pg_temp.lab_demo_id('report:' || v.visit), e.patient_id, e.physician_id, v.type, v.title, v.content,
       (e.completed_at AT TIME ZONE hms_hospital_time_zone())::date, true
FROM (VALUES
    ('diabetes-2', 'OTHER',      'Diyabet izlem raporu', 'Demo: HbA1c değeri düşüyor. Diyet ve ilaç tedavisine devam edilecek.'),
    ('anemia-1',   'SICK_LEAVE', 'İstirahat raporu',     'Demo: Halsizlik nedeniyle 2 gün istirahat uygundur.'),
    ('checkup-1',  'HEALTH',     'Sağlık taraması raporu', 'Demo: Tarama testlerinin tümü normal sınırlardadır.')
) AS v (visit, type, title, content)
JOIN encounters e ON e.id = pg_temp.lab_demo_id('encounter:' || v.visit) AND e.status = 'COMPLETED';

DELETE FROM demo_reports r WHERE EXISTS (SELECT 1 FROM medical_reports m WHERE m.id = r.id);

CREATE TEMPORARY TABLE demo_report_file ON COMMIT DROP AS
SELECT decode(
    'JVBERi0xLjQKMSAwIG9iago8PC9UeXBlL0NhdGFsb2cvUGFnZXMgMiAwIFI+PgplbmRvYmoKMiAwIG9iago8PC9UeXBlL1BhZ2VzL0tpZHNbMy'
    || 'AwIFJdL0NvdW50IDE+PgplbmRvYmoKMyAwIG9iago8PC9UeXBlL1BhZ2UvUGFyZW50IDIgMCBSL01lZGlhQm94WzAgMCA1OTUgODQyXS9SZXNv'
    || 'dXJjZXM8PC9Gb250PDwvRjEgNSAwIFI+Pj4+L0NvbnRlbnRzIDQgMCBSPj4KZW5kb2JqCjQgMCBvYmoKPDwvTGVuZ3RoIDE3Nj4+CnN0cmVhbQ'
    || 'pCVCAvRjEgMTQgVGYgNjAgNzgwIFRkIDIyIFRMIChITVMgQ29tbXVuaXR5IC0gRGVtbyBNZWRpY2FsIFJlcG9ydCkgVGogVCogKFN5bnRoZXRp'
    || 'YyBkb2N1bWVudCBmb3IgZGVtb25zdHJhdGlvbnMgb25seS4pIFRqIFQqIChJdCBjb250YWlucyBubyByZWFsIHBhdGllbnQgaW5mb3JtYXRpb2'
    || '4uKSBUaiBUKiBFVAplbmRzdHJlYW0KZW5kb2JqCjUgMCBvYmoKPDwvVHlwZS9Gb250L1N1YnR5cGUvVHlwZTEvQmFzZUZvbnQvSGVsdmV0aWNh'
    || 'Pj4KZW5kb2JqCnhyZWYKMCA2CjAwMDAwMDAwMDAgNjU1MzUgZiAKMDAwMDAwMDAwOSAwMDAwMCBuIAowMDAwMDAwMDU0IDAwMDAwIG4gCjAwMD'
    || 'AwMDAxMDUgMDAwMDAgbiAKMDAwMDAwMDIxNyAwMDAwMCBuIAowMDAwMDAwNDQyIDAwMDAwIG4gCnRyYWlsZXIKPDwvU2l6ZSA2L1Jvb3QgMSAw'
    || 'IFI+PgpzdGFydHhyZWYKNTA1CiUlRU9GCg==', 'base64') AS content;

INSERT INTO medical_reports (id, patient_id, author_id, type, title, report_date, content, file_name, file_size, file_sha256)
SELECT r.id, r.patient_id, r.author_id, r.type, r.title, r.report_date, r.content,
       CASE WHEN r.with_file THEN 'demo-report.pdf' END,
       CASE WHEN r.with_file THEN octet_length(f.content) END,
       CASE WHEN r.with_file THEN encode(sha256(f.content), 'hex') END
FROM demo_reports r CROSS JOIN demo_report_file f;

INSERT INTO medical_report_files (report_id, content)
SELECT r.id, f.content FROM demo_reports r CROSS JOIN demo_report_file f WHERE r.with_file;

-- -----------------------------------------------------------------------------
-- 4. Yatış bilgileri (V31): yalnızca us99_demo_hospital_activity'nin açtığı ve bilgisi boş yatışlar
-- -----------------------------------------------------------------------------
-- Taburcu edilmiş yatış değiştirilemez; geçmiş demo yatışları dolsun diye bu kural yalnızca bu işlem süresince kapatılır.
-- Hata olursa Flyway işlemi geri alır.
ALTER TABLE admissions DISABLE TRIGGER trg_10_admissions_guard;

UPDATE admissions a
   SET reason = x.reason, responsible_physician_id = x.physician_id,
       discharge_summary = CASE WHEN a.discharged_at IS NOT NULL THEN x.summary END
  FROM (
    SELECT adm.id, t.reasons[1 + pg_temp.demo_pick('reason:' || adm.id, 3)] AS reason,
           t.summaries[1 + pg_temp.demo_pick('reason:' || adm.id, 3)] AS summary,
           (SELECT d.id FROM doctors d WHERE d.department_id = w.department_id
             ORDER BY md5(adm.id::text || d.id) LIMIT 1) AS physician_id
    FROM hospital_beds b
    JOIN hospital_wards w ON w.id = b.ward_id
    JOIN departments dep ON dep.id = w.department_id
    CROSS JOIN generate_series(0, 40) AS stay
    JOIN admissions adm ON adm.id = pg_temp.demo_id('admission:' || b.id || ':' || stay)
    JOIN (VALUES
        ('İç Hastalıkları',
         ARRAY['Demo: Kontrolsüz kan şekeri', 'Demo: Zatürre tedavisi', 'Demo: Böbrek işlevlerinin izlenmesi'],
         ARRAY['Demo: Kan şekeri düzenlendi, ilaç dozu güncellendi. İki hafta sonra kontrol.', 'Demo: Ateş düştü, damar yolu tedavisi tamamlandı. Ağızdan tedaviye geçildi.', 'Demo: Değerler düzeldi. Bol sıvı ve bir hafta sonra tahlil önerildi.']),
        ('Genel Cerrahi',
         ARRAY['Demo: Apandisit ameliyatı', 'Demo: Safra kesesi ameliyatı', 'Demo: Fıtık ameliyatı'],
         ARRAY['Demo: Ameliyat sorunsuz geçti, yara temiz. On gün sonra dikiş kontrolü.', 'Demo: Kapalı ameliyat yapıldı. Yağsız beslenme önerildi.', 'Demo: Ameliyat sonrası izlem olağan. Bir ay ağır kaldırılmamalı.']),
        ('Kardiyoloji',
         ARRAY['Demo: Göğüs ağrısının izlenmesi', 'Demo: Ritim bozukluğu', 'Demo: Kalp yetmezliği tedavisi'],
         ARRAY['Demo: Kalp krizi bulgusu yok. İlaç tedavisi düzenlendi.', 'Demo: Ritim normale döndü. Bir ay sonra ritim kaydı önerildi.', 'Demo: Ödem azaldı, günlük kilo takibi önerildi.']),
        ('Ortopedi ve Travmatoloji',
         ARRAY['Demo: Kalça kırığı ameliyatı', 'Demo: Diz protezi ameliyatı', 'Demo: El bileği kırığı'],
         ARRAY['Demo: Destekle yürüyor. Fizik tedavi planlandı.', 'Demo: Protez yerinde, eklem hareketi yeterli. Altı hafta sonra kontrol.', 'Demo: Alçı uygulandı. Üç hafta sonra film çekilecek.']),
        ('Nöroloji',
         ARRAY['Demo: Baş dönmesi ve denge kaybı', 'Demo: Epilepsi nöbeti sonrası izlem', 'Demo: İnme şüphesi'],
         ARRAY['Demo: Yakınmalar geriledi. Görüntüleme olağan.', 'Demo: Nöbet tekrarlamadı. İlaç düzeyi kontrol edilecek.', 'Demo: İnme bulgusu saptanmadı. Tansiyon izlemi önerildi.']),
        ('Çocuk Sağlığı ve Hastalıkları',
         ARRAY['Demo: Yüksek ateş', 'Demo: Bronşiyolit', 'Demo: Sıvı kaybı'],
         ARRAY['Demo: Ateş düştü, genel durum iyi.', 'Demo: Solunum rahatladı, oksijen gereksinimi yok.', 'Demo: Sıvı açığı kapandı, ağızdan beslenme başladı.'])
    ) AS t (department, reasons, summaries) ON t.department = dep.name
  ) AS x
 WHERE a.id = x.id AND a.reason IS NULL AND a.responsible_physician_id IS NULL AND a.discharge_summary IS NULL;

ALTER TABLE admissions ENABLE TRIGGER trg_10_admissions_guard;

-- -----------------------------------------------------------------------------
-- 5. Bakım planı (V30): demo bakımındaki yataklar; sorumlu, hesabı açık temizlik personelidir
-- -----------------------------------------------------------------------------
UPDATE hospital_beds b
   SET maintenance_responsible_id = s.staff_member_id,
       maintenance_due_on = (now() AT TIME ZONE hms_hospital_time_zone())::date + 3 + pg_temp.demo_pick('due:' || b.id, 5)
  FROM user_accounts s
 WHERE s.username = 'cleaning.demo' AND s.status = 'ACTIVE'
   AND b.status = 'OUT_OF_SERVICE' AND b.status_reason LIKE 'Demo:%'
   AND b.maintenance_responsible_id IS NULL AND b.maintenance_due_on IS NULL;

SELECT set_config('hms.trusted_op', '', true);
