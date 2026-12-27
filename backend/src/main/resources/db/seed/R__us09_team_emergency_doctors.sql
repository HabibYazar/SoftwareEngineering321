-- =============================================================================
-- HMS Community | Flyway yinelenebilir (repeatable) migration: Acil Tıp demo doktorları
--
-- YALNIZCA YEREL DEMO İÇİNDİR (HMS_FLYWAY_LOCATIONS içinde classpath:db/seed).
-- "Acil Tıp" bölümü doktorsuzdu; proje ekibinin isteğiyle ekip üyelerinin adları demo doktoru
-- olarak eklenir. Unvanlar demo içindir. Telefon, e-posta veya kullanıcı hesabı YOKTUR.
--
-- Acil Tıp hafta sonu da açıktır: çalışma saatleri her gün 09:00-12:00 ve 13:00-17:00'dir.
-- Dosya adı sırası önemlidir: bölümü us09_synthetic_doctor_directory ekler; vardiya ve randevuları
-- us99_demo_hospital_activity üretir.
--
-- Yineleme güvenliği: var olan doktor, bölüm ataması veya çalışma saati değiştirilmez. Tek silinen kayıt, bu dosyanın
-- önceki sürümünün eklediği "Dr. Doom" adlı uydurma doktordur (aşağıdaki ilk bölüm).
-- =============================================================================

SELECT set_config('hms.trusted_op', 'migration', true);

-- "Dr. Doom" demo listesinden çıkarıldı. Daha önce yüklendiği veritabanlarından da randevuları, muayeneleri ve
-- vardiyalarıyla birlikte silinir. Adı değiştirilmiş veya hesap açılmış ya da başka işlemlerde adı geçen kayıt
-- silinmez: demo verisi, uygulamanın açılışını durduracak bir hata üretmemelidir.
DO $$
DECLARE
    c_doom constant uuid := '5e0d0000-0000-4000-8000-000000000212';
BEGIN
    IF NOT EXISTS (SELECT 1 FROM staff_members s WHERE s.id = c_doom AND s.last_name = 'Doom') THEN
        RETURN;
    END IF;
    IF EXISTS (SELECT 1 FROM user_accounts a WHERE a.staff_member_id = c_doom)
       OR EXISTS (SELECT 1 FROM admissions a WHERE c_doom IN (a.admitted_by, a.discharged_by, a.responsible_physician_id))
       OR EXISTS (SELECT 1 FROM lab_requests l WHERE l.resulted_by = c_doom)
       OR EXISTS (SELECT 1 FROM medical_reports m WHERE m.author_id = c_doom) THEN
        RAISE NOTICE 'Dr. Doom is used by other records and stays in the list';
        RETURN;
    END IF;
    PERFORM set_config('hms.delete_reason', 'Removed from the demo doctor list by the project team', true);
    -- Muayene, not ve laboratuvar istekleri randevuyla; bölüm, çalışma saati ve vardiyalar personel kaydıyla silinir.
    DELETE FROM appointments a WHERE a.physician_id = c_doom;
    SET CONSTRAINTS ALL IMMEDIATE;
    SET CONSTRAINTS ALL DEFERRED;
    DELETE FROM staff_members s WHERE s.id = c_doom;
    PERFORM set_config('hms.delete_reason', '', true);
END
$$;

CREATE TEMPORARY TABLE seed_team_doctors (id uuid, title text, first_name text, last_name text) ON COMMIT DROP;
INSERT INTO seed_team_doctors (id, title, first_name, last_name) VALUES
('5e0d0000-0000-4000-8000-000000000211', 'Uzm. Dr.',  'Ali Ardıl',   'Erkol'),
('5e0d0000-0000-4000-8000-000000000213', 'Doç. Dr.',  'Arda Servet', 'Usta'),
('5e0d0000-0000-4000-8000-000000000214', 'Prof. Dr.', 'Hüseyin',     'Tutak'),
('5e0d0000-0000-4000-8000-000000000215', 'Doç. Dr.',  'Yılmaz',      'Şanlı'),
('5e0d0000-0000-4000-8000-000000000216', 'Dr.',       'Yusuf Arda',  'Şanlı'),
('5e0d0000-0000-4000-8000-000000000217', 'Prof. Dr.', 'Habib',       'Yazar');

INSERT INTO staff_members (id, role_id, first_name, last_name, title, specialty)
SELECT s.id, r.id, s.first_name, s.last_name, s.title, 'Acil Tıp'
FROM seed_team_doctors s
JOIN roles r ON r.code = 'Physician'
WHERE NOT EXISTS (SELECT 1 FROM staff_members m WHERE m.id = s.id);

INSERT INTO doctor_departments (staff_member_id, department_id)
SELECT s.id, d.id
FROM seed_team_doctors s
JOIN staff_members m ON m.id = s.id
JOIN roles r ON r.id = m.role_id AND r.code = 'Physician'
JOIN departments d ON lower(d.name) = lower('Acil Tıp') AND d.is_active
WHERE NOT EXISTS (SELECT 1 FROM doctor_departments x WHERE x.staff_member_id = s.id);

INSERT INTO physician_working_hours (staff_member_id, day_of_week, starts_at, ends_at)
SELECT d.id, day, hours.starts_at, hours.ends_at
FROM seed_team_doctors s
JOIN doctors d ON d.id = s.id
CROSS JOIN generate_series(1, 7) AS day
CROSS JOIN (VALUES (time '09:00', time '12:00'), (time '13:00', time '17:00')) AS hours (starts_at, ends_at)
WHERE NOT EXISTS (SELECT 1 FROM physician_working_hours w WHERE w.staff_member_id = d.id);

SELECT set_config('hms.trusted_op', '', true);
