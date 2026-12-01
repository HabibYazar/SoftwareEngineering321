-- =============================================================================
-- HMS Community | Flyway migration V11
-- US-17.1 (#116, veri #117): muayene notunda yalnızca etkin ICD-10 kodu.
--
-- Backend (ClinicalNoteService, #119) yalnızca etkin kodları kabul eder; veritabanı ise V8'de
-- pasif (is_active = false) bir kodu da kabul ediyordu. Bu migration aynı kuralı veritabanına
-- ekler: yeni yazılan ya da kodu değiştirilen notta pasif veya katalogda olmayan kod HV001
-- (alan icd10Code, NOT_ALLOWED) ile reddedilir; ham 23503 yerine okunabilir alan hatası döner.
-- Kod sonradan pasifleşirse eski notlar olduğu gibi geçerli kalır ve düzenlenebilir.
--
-- Tanı metni bilinçli olarak zorunlu kalır: yalnızca kod seçildiğinde backend kodun Türkçe adını
-- tanı metnine yazar, böylece OpenAPI ClinicalNote.diagnosis her zaman doludur.
-- V10 (onaylı ICD-10 listesi) ile aynı PR'da, ondan sonra uygulanır.
-- =============================================================================

SELECT set_config('hms.trusted_op', 'migration', false);

CREATE FUNCTION clinical_notes_active_icd10() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path = public, pg_temp
AS $$
BEGIN
    IF NEW.icd10_code IS NOT NULL
       AND (TG_OP = 'INSERT' OR NEW.icd10_code IS DISTINCT FROM OLD.icd10_code)
       AND NOT EXISTS (SELECT 1 FROM icd10_codes c WHERE c.code = NEW.icd10_code AND c.is_active) THEN
        PERFORM hms_raise_validation(TG_TABLE_NAME, jsonb_build_array(jsonb_build_object(
            'field', 'icd10Code', 'column', 'icd10_code', 'dataType', 'text', 'error', 'NOT_ALLOWED',
            'message',   'ICD-10 kodu onaylı listede yok veya artık kullanılmıyor; listeden etkin bir kod seçin.',
            'messageEn', 'The ICD-10 code is not in the approved list or is no longer in use; choose an active code.')));
    END IF;
    RETURN NEW;
END
$$;

-- field_rules doğrulamasından (trg_30) sonra, zaman damgasından (trg_40) önce.
CREATE TRIGGER trg_31_clinical_notes_active_icd10 BEFORE INSERT OR UPDATE ON clinical_notes
    FOR EACH ROW EXECUTE FUNCTION clinical_notes_active_icd10();

SELECT set_config('hms.trusted_op', '', false);
