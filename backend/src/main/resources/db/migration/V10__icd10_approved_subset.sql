-- =============================================================================
-- HMS Community | Flyway migration V10
-- US-17.1 (#116, veri #117): onaylı ICD-10 alt kümesi - poliklinikte en sık konulan 76 tanı.
--
-- Referans verisidir (sınıflandırma kodları); kişi veya hasta verisi içermez. Kodlar WHO
-- ICD-10 (2019) sınıflandırmasından alınmıştır; Türkçe adları Ürün Sahibi, Sağlık Bakanlığı
-- ICD-10 listesiyle karşılaştırarak onaylar.
--
-- V8 tabloyu boş bırakır. Yerel demo alt kümesi (db/seed/R__us17_demo_icd10_subset.sql)
-- ON CONFLICT DO NOTHING kullandığı için bu migration'la çakışmaz; oradaki 7 kodun hepsi bu
-- listede de vardır. Bir kod listeden çıkarılacaksa silinmez, is_active = false yapılır:
-- eski muayene notları koda bağlı kalır (yabancı anahtar).
-- =============================================================================

SELECT set_config('hms.trusted_op', 'migration', false);

INSERT INTO icd10_codes (code, title) VALUES
-- Enfeksiyonlar
('A09',   'Enfeksiyöz ve tanımlanmamış kaynaklı diğer gastroenterit ve kolit'),
('B34.9', 'Viral enfeksiyon, tanımlanmamış'),
('B35.1', 'Tırnak mantarı (tinea unguium)'),
-- Kan, endokrin ve metabolizma
('D50.9', 'Demir eksikliği anemisi, tanımlanmamış'),
('E03.9', 'Hipotiroidi, tanımlanmamış'),
('E05.9', 'Tirotoksikoz (hipertiroidi), tanımlanmamış'),
('E10.9', 'Tip 1 diabetes mellitus, komplikasyonsuz'),
('E11.9', 'Tip 2 diabetes mellitus, komplikasyonsuz'),
('E55.9', 'D vitamini eksikliği, tanımlanmamış'),
('E66.9', 'Obezite, tanımlanmamış'),
('E78.5', 'Hiperlipidemi, tanımlanmamış'),
-- Ruh sağlığı ve sinir sistemi
('F32.9', 'Depresif epizod, tanımlanmamış'),
('F41.1', 'Yaygın anksiyete bozukluğu'),
('F41.9', 'Anksiyete bozukluğu, tanımlanmamış'),
('G40.9', 'Epilepsi, tanımlanmamış'),
('G43.9', 'Migren, tanımlanmamış'),
('G44.2', 'Gerilim tipi baş ağrısı'),
('G47.0', 'Uykuya başlama ve sürdürme bozuklukları (uykusuzluk)'),
-- Göz ve kulak
('H10.9', 'Konjonktivit, tanımlanmamış'),
('H52.4', 'Presbiyopi'),
('H66.9', 'Otitis media, tanımlanmamış'),
('H81.1', 'Benign paroksismal pozisyonel vertigo'),
-- Dolaşım sistemi
('I10',   'Esansiyel (primer) hipertansiyon'),
('I20.9', 'Angina pektoris, tanımlanmamış'),
('I25.1', 'Aterosklerotik kalp hastalığı'),
('I50.9', 'Kalp yetmezliği, tanımlanmamış'),
('I83.9', 'Alt ekstremite varisleri, ülser veya enflamasyon olmadan'),
-- Solunum sistemi
('J00',   'Akut nazofarenjit (soğuk algınlığı)'),
('J01.9', 'Akut sinüzit, tanımlanmamış'),
('J02.9', 'Akut farenjit, tanımlanmamış'),
('J03.9', 'Akut tonsillit, tanımlanmamış'),
('J06.9', 'Akut üst solunum yolu enfeksiyonu, tanımlanmamış'),
('J11.1', 'İnfluenza, diğer solunum yolu bulgularıyla, virüs tanımlanmamış'),
('J18.9', 'Pnömoni, tanımlanmamış'),
('J20.9', 'Akut bronşit, tanımlanmamış'),
('J30.4', 'Alerjik rinit, tanımlanmamış'),
('J44.9', 'Kronik obstrüktif akciğer hastalığı, tanımlanmamış'),
('J45.9', 'Astım, tanımlanmamış'),
-- Sindirim sistemi
('K21.9', 'Özofajitsiz gastroözofageal reflü hastalığı'),
('K29.7', 'Gastrit, tanımlanmamış'),
('K30',   'Fonksiyonel dispepsi'),
('K58.9', 'İrritabl bağırsak sendromu, diyaresiz'),
('K59.0', 'Kabızlık'),
('K80.2', 'Kolesistitsiz safra kesesi taşı'),
-- Deri
('L20.9', 'Atopik dermatit, tanımlanmamış'),
('L30.9', 'Dermatit, tanımlanmamış'),
('L50.9', 'Ürtiker, tanımlanmamış'),
('L70.0', 'Akne vulgaris'),
-- Kas-iskelet sistemi
('M17.9', 'Gonartroz, tanımlanmamış'),
('M25.5', 'Eklem ağrısı'),
('M51.1', 'Radikülopatili lomber ve diğer intervertebral disk bozuklukları'),
('M54.2', 'Servikalji (boyun ağrısı)'),
('M54.5', 'Bel ağrısı'),
('M75.1', 'Rotator manşet sendromu'),
('M79.1', 'Miyalji'),
('M81.9', 'Osteoporoz, tanımlanmamış'),
-- Üriner ve genital sistem
('N20.0', 'Böbrek taşı'),
('N39.0', 'Yeri belirtilmemiş idrar yolu enfeksiyonu'),
('N40',   'Prostat hiperplazisi'),
('N76.0', 'Akut vajinit'),
('N94.6', 'Dismenore, tanımlanmamış'),
-- Belirtiler ve bulgular
('R05',   'Öksürük'),
('R07.4', 'Göğüs ağrısı, tanımlanmamış'),
('R10.4', 'Diğer ve tanımlanmamış karın ağrısı'),
('R11',   'Bulantı ve kusma'),
('R42',   'Baş dönmesi'),
('R50.9', 'Ateş, tanımlanmamış'),
('R51',   'Baş ağrısı'),
('R53',   'Halsizlik ve yorgunluk'),
-- Yaralanma ve dış etkenler
('S93.4', 'Ayak bileği burkulması ve gerilmesi'),
('T78.4', 'Alerji, tanımlanmamış'),
-- Sağlık hizmetine başvuru nedenleri
('Z00.0', 'Genel tıbbi muayene'),
('Z01.4', 'Jinekolojik muayene (genel, rutin)'),
('Z30.0', 'Kontrasepsiyon hakkında genel danışmanlık'),
('Z34.9', 'Normal gebeliğin izlenmesi, tanımlanmamış'),
('Z76.0', 'Tekrar reçete için başvuru')
ON CONFLICT (code) DO UPDATE SET title = EXCLUDED.title, is_active = true;

SELECT set_config('hms.trusted_op', '', false);
