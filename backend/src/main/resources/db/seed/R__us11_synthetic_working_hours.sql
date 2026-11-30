-- =============================================================================
-- HMS Community | Flyway yinelenebilir (repeatable) migration: US-11 demo çalışma saatleri
--
-- YALNIZCA YEREL DEMO İÇİNDİR (HMS_FLYWAY_LOCATIONS içinde classpath:db/seed).
-- Doktor dizinindeki her hekime hafta içi 09:00-12:00 ve 13:00-17:00 sentetik çalışma saati
-- verir; ayrıca demo hekim hesabını (doctor.demo) randevu verilebilir olması için bir
-- departmana atar. Daha önce çalışma saati veya departmanı olan kayıtlara dokunulmaz.
-- =============================================================================

SELECT set_config('hms.trusted_op', 'migration', true);

INSERT INTO doctor_departments (staff_member_id, department_id)
SELECT s.id, d.id
FROM user_accounts a
JOIN staff_members s ON s.id = a.staff_member_id
JOIN roles r ON r.id = s.role_id AND r.code = 'Physician'
JOIN departments d ON d.name = 'Kardiyoloji' AND d.is_active
WHERE a.username = 'doctor.demo'
  AND NOT EXISTS (SELECT 1 FROM doctor_departments x WHERE x.staff_member_id = s.id);

INSERT INTO physician_working_hours (staff_member_id, day_of_week, starts_at, ends_at)
SELECT d.id, day, hours.starts_at, hours.ends_at
FROM doctors d
CROSS JOIN generate_series(1, 5) AS day
CROSS JOIN (VALUES (time '09:00', time '12:00'), (time '13:00', time '17:00')) AS hours (starts_at, ends_at)
WHERE NOT EXISTS (SELECT 1 FROM physician_working_hours w WHERE w.staff_member_id = d.id);

SELECT set_config('hms.trusted_op', '', true);
