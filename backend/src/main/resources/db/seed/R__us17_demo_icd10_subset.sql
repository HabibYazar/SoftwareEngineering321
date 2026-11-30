-- =============================================================================
-- HMS Community | Flyway yinelenebilir (repeatable) migration: US-17.1 demo ICD-10 alt kümesi
--
-- YALNIZCA YEREL DEMO İÇİNDİR (HMS_FLYWAY_LOCATIONS içinde classpath:db/seed). Onaylı ICD-10
-- alt kümesi #117 (veri iş akışı) ile gelecektir; bu dosya onun yerine geçmez. Kodlar herkese
-- açık sınıflandırmadan alınmıştır ve herhangi bir hastaya ait veri içermez.
-- =============================================================================

INSERT INTO icd10_codes (code, title) VALUES
('E11.9', 'Tip 2 diyabet, komplikasyonsuz'),
('I10',   'Esansiyel (primer) hipertansiyon'),
('J00',   'Akut nazofarenjit (soğuk algınlığı)'),
('J45.9', 'Astım, tanımlanmamış'),
('K29.7', 'Gastrit, tanımlanmamış'),
('M54.5', 'Bel ağrısı'),
('R51',   'Baş ağrısı')
ON CONFLICT (code) DO NOTHING;
