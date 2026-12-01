-- =============================================================================
-- HMS Community | Flyway migration V12
-- US-02 (#130): Ürün Sahibinin rol-izin matrisi kararları (1 Aralık 2026).
--
-- 1. Hekim hasta bilgisini görebilir (PATIENT_VIEW): hasta arama ve hasta profili.
--    Hasta kaydı ve güncelleme (PATIENT_CREATE / PATIENT_UPDATE) Resepsiyonistte kalır.
-- 2. Yönetici klinik notları görebilir: V1 kuralıyla zaten her izne sahiptir, değişiklik yok.
--    US-18 (#138) kabul kriteri buna göre "Hekim ve Yönetici" olarak güncellenir.
-- 3. Hemşire, Hasta Bakım, Laboratuvar ve Temizlik rolleri kendi hikâyeleri gelene kadar
--    izinsiz kalır (varsayılan red), değişiklik yok.
--
-- Kişi verisi içermez. Yönetici bu satırı sonradan US-05 ile kaldırabilir (role_permissions).
-- Backend testlerindeki matris kopyası (InMemoryStaffSessionStore.INITIAL_DATABASE_MATRIX)
-- aynı PR'da güncellenir.
-- =============================================================================

SELECT set_config('hms.trusted_op', 'migration', false);

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
JOIN permissions p ON p.code = 'PATIENT_VIEW'
WHERE r.code = 'Physician'
ON CONFLICT DO NOTHING;

SELECT set_config('hms.trusted_op', '', false);
