-- =============================================================================
-- HMS Community | Flyway migration V14
-- US-05 / US-11: yöneticinin hekim çalışma saatlerini API üzerinden düzenlemesi.
--
-- V6'da çalışma saatleri yalnızca okunuyordu (backend'in tablo üzerinde SELECT yetkisi vardı).
-- Bu migration:
--   * backend rolüne (hms_app) physician_working_hours üzerinde INSERT/UPDATE/DELETE verir.
--     Satır düzeyindeki izin kontrolü değişmez: V6'daki hms_guard tetikleyicisi her yazmada
--     DEPARTMENT_MANAGE ister; değişiklikler audit_row_change ile önceki/sonraki değerleriyle loglanır.
--   * aynı hekimin aynı gündeki aralıklarının çakışmasını veritabanında engeller (HB006).
--     V6'daki benzersizlik kısıtı yalnızca aynı başlangıç saatini engelliyordu; 09:00-12:00 ile
--     11:00-14:00 gibi çakışan aralıklar slot hesabında çift sayılabilirdi.
-- Kişi verisi içermez. Mevcut veride çakışan aralık varsa migration durur.
-- =============================================================================

SELECT set_config('hms.trusted_op', 'migration', false);

INSERT INTO hms_error_codes (sqlstate, name, http_status, message_tr, message_en, story) VALUES
('HB006', 'WORKING_HOURS_OVERLAP', 400,
 'Hekimin aynı gündeki çalışma saatleri çakışamaz.', 'A physician''s working hours on the same day must not overlap.',
 'US-05, US-11');

-- Mevcut veri: çakışan aralık varsa sessizce geçmek yerine dur.
DO $$
BEGIN
    IF EXISTS (SELECT 1
               FROM physician_working_hours a
               JOIN physician_working_hours b
                 ON b.staff_member_id = a.staff_member_id
                AND b.day_of_week = a.day_of_week
                AND b.id <> a.id
                AND a.starts_at < b.ends_at
                AND b.starts_at < a.ends_at) THEN
        RAISE EXCEPTION 'physician_working_hours contains overlapping ranges; fix them before V14';
    END IF;
END
$$;

CREATE FUNCTION physician_working_hours_no_overlap() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path = public, pg_temp
AS $$
BEGIN
    -- Aynı hekim için eşzamanlı iki yazma birbirini görmeden çakışan aralık ekleyemesin.
    PERFORM pg_advisory_xact_lock(7310014, hashtext(NEW.staff_member_id::text));
    IF EXISTS (SELECT 1
               FROM physician_working_hours w
               WHERE w.staff_member_id = NEW.staff_member_id
                 AND w.day_of_week = NEW.day_of_week
                 AND w.id <> NEW.id
                 AND w.starts_at < NEW.ends_at
                 AND NEW.starts_at < w.ends_at) THEN
        RAISE EXCEPTION USING ERRCODE = 'HB006', MESSAGE = 'WORKING_HOURS_OVERLAP';
    END IF;
    RETURN NEW;
END
$$;

CREATE TRIGGER trg_20_physician_working_hours_overlap BEFORE INSERT OR UPDATE ON physician_working_hours
    FOR EACH ROW EXECUTE FUNCTION physician_working_hours_no_overlap();

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'hms_app') THEN
        GRANT INSERT, UPDATE, DELETE ON physician_working_hours TO hms_app;
    END IF;
END
$$;

SELECT set_config('hms.trusted_op', '', false);
