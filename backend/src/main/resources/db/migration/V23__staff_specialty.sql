-- =============================================================================
-- HMS Community | Flyway migration V23
-- Personel uzmanlık alanı (isteğe bağlı). Bölüm (doctor_departments) hekimin görev yeridir; uzmanlık alanı
-- hekimin branşıdır ve bölümden farklı olabilir (ör. İç Hastalıkları bölümünde Gastroenteroloji).
--
-- Personel hesabı yönetimiyle (STAFF_ACCOUNT_MANAGE) düzenlenir; değişiklik STAFF_MEMBER denetim kaydında
-- önceki/sonraki değerleriyle görünür. Var olan satırlar NULL kalır; bu migration veri eklemez.
-- =============================================================================

SELECT set_config('hms.trusted_op', 'migration', false);

ALTER TABLE staff_members
    ADD COLUMN specialty text,
    ADD CONSTRAINT ck_staff_members_specialty CHECK (specialty IS NULL OR btrim(specialty) <> '');

INSERT INTO field_rules (table_name, column_name, api_field, data_type, label_tr, label_en, required,
                         max_length, pattern, allowed_values, min_value, max_value, unique_mode, immutable, sort_order) VALUES
('staff_members', 'specialty', 'specialty', 'text', 'Uzmanlık alanı', 'Specialty', false, 100, NULL, NULL, NULL, NULL, NULL, false, 9);

SELECT set_config('hms.trusted_op', '', false);
