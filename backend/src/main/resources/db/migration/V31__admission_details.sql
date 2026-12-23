-- =============================================================================
-- HMS Community | Flyway migration V31
-- US-23 (#173): yatış nedeni, sorumlu hekim ve taburcu özeti.
-- Gereksinimler: SRS 3.7, FR-23.7 – FR-23.11, DR-23.7 – DR-23.10.
-- V18 bunları kapsam dışı bırakmıştı; PO kararıyla (23 Aralık 2026) eklendi.
--
-- admissions'a üç sütun eklenir:
--   reason                    yatış nedeni, en çok 1000 karakter.
--   responsible_physician_id  hastadan sorumlu hekim: hekim kategorisinde (Hekim veya Doktor) ve hesabı
--                             kapatılmamış olmalıdır (HV001).
--   discharge_summary         taburcu özeti, en çok 4000 karakter; yalnızca taburcuyla birlikte yazılır (HB009).
--
-- Kurallar:
--   * Yatış sürerken neden düzeltilebilir ve hasta başka hekime devredilebilir (ADMISSION_MANAGE).
--     Taburcudan sonra hiçbiri değişmez (V18, HB009).
--   * Hekimin hesabı sonradan kapatılırsa kayıt değişmez; hasta başka hekime devredilebilir.
--   * Sütunlar veritabanında boş olabilir: önceki yatışlarda bu bilgiler yoktur ve yalnızca hasta ile yatağı
--     gönderen bugünkü backend değişmeden çalışır. Yeni yatışta neden ve hekimi, taburcuda özeti API
--     zorunlu kılar (FR-23.10).
--   * Denetim kaydı metinleri değil, yalnızca değişen alan adlarını ve hasta kimliğini tutar (V7, V18).
--
-- Backend için: neden ve özet klinik metindir. ADMISSION_VIEW Resepsiyonistte de vardır; bu iki alan yalnızca
-- ADMISSION_MANAGE yetkisi olan hesaplara döndürülmelidir (FR-23.11).
--
-- Bu migration backend değişikliğinden önce birleşebilir. Veri satırı EKLEMEZ, kişi verisi içermez.
-- =============================================================================

SELECT set_config('hms.trusted_op', 'migration', false);

ALTER TABLE admissions
    ADD COLUMN reason                   text,
    ADD COLUMN responsible_physician_id uuid REFERENCES staff_members (id),
    ADD COLUMN discharge_summary        text,
    ADD CONSTRAINT ck_admissions_reason  CHECK (btrim(reason) <> '' AND char_length(reason) <= 1000),
    ADD CONSTRAINT ck_admissions_summary CHECK (btrim(discharge_summary) <> '' AND char_length(discharge_summary) <= 4000),
    ADD CONSTRAINT ck_admissions_summary_discharged CHECK (discharge_summary IS NULL OR discharged_at IS NOT NULL);
CREATE INDEX idx_admissions_responsible ON admissions (responsible_physician_id, admitted_at);

INSERT INTO field_rules (table_name, column_name, api_field, data_type, label_tr, label_en, required,
                         max_length, pattern, allowed_values, min_value, max_value, unique_mode, immutable, sort_order) VALUES
('admissions', 'reason',                   'reason',                 'text', 'Yatış nedeni',   'Admission reason',
 false, 1000, NULL, NULL, NULL, NULL, NULL, false, 3),
('admissions', 'responsible_physician_id', 'responsiblePhysicianId', 'uuid', 'Sorumlu hekim',  'Responsible physician',
 false, NULL, NULL, NULL, NULL, NULL, NULL, false, 4),
('admissions', 'discharge_summary',        'dischargeSummary',       'text', 'Taburcu özeti',  'Discharge summary',
 false, 4000, NULL, NULL, NULL, NULL, NULL, false, 5);

-- Yetki ve kapanmış yatış kuralı V18'deki admissions_guard içindedir; boş metin hms_validate_row ile NULL olur.
CREATE FUNCTION admissions_details() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path = public, pg_temp
AS $$
BEGIN
    IF NEW.discharge_summary IS NOT NULL AND NEW.discharged_at IS NULL THEN
        RAISE EXCEPTION USING ERRCODE = 'HB009', MESSAGE = 'ADMISSION_STATE_CONFLICT: the discharge summary is written with the discharge';
    END IF;
    IF NEW.responsible_physician_id IS NULL
       OR (TG_OP = 'UPDATE' AND NEW.responsible_physician_id IS NOT DISTINCT FROM OLD.responsible_physician_id) THEN
        RETURN NEW;
    END IF;
    IF NOT (hms_is_physician(NEW.responsible_physician_id) AND hms_is_active_staff(NEW.responsible_physician_id)) THEN
        PERFORM hms_raise_field_error('admissions', 'responsible_physician_id', 'NOT_ALLOWED',
                                      'hesabı açık hekimler', 'physicians with an active account');
    END IF;
    RETURN NEW;
END
$$;

CREATE TRIGGER trg_35_admissions_details BEFORE INSERT OR UPDATE ON admissions
    FOR EACH ROW EXECUTE FUNCTION admissions_details();

SELECT set_config('hms.trusted_op', '', false);
