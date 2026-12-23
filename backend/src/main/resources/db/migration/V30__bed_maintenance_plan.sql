-- =============================================================================
-- HMS Community | Flyway migration V30
-- US-24 (#313): kullanım dışı yatağın bakım planı: işi kim, ne zamana kadar bitirecek?
-- Gereksinimler: SRS 3.7, FR-24.5 – FR-24.8, DR-24.7 – DR-24.10.
--
-- hospital_beds'e iki sütun eklenir; ikisi de yalnızca OUT_OF_SERVICE durumunda dolu olabilir:
--   maintenance_responsible_id  işten sorumlu personel. Hesabı kapatılmış personel seçilemez (HV001).
--   maintenance_due_on          tahmini bitiş tarihi. Girilirken geçmiş bir gün olamaz (HV001); sonradan
--                               geçerse yatak bakım listesinde gecikmiş görünür.
-- Bakımın nedeni (status_reason) ve başlangıcı (status_changed_at) V19'dan beri kayıtlıdır.
--
-- Kurallar:
--   * İkisi de isteğe bağlıdır. Yalnızca durum ve gerekçe gönderen bugünkü backend değişmeden çalışır;
--     gerekçeyi değiştirmek planı silmez.
--   * Planı değiştirmek BED_STATUS_MANAGE ister (Hemşire ve Yönetici), yatağın durumu gibi.
--   * Yatak OUT_OF_SERVICE durumundan çıkınca plan kendiliğinden silinir; geçmişi denetim kaydındadır.
--   * Başka durumdaki yatağa plan yazılamaz (HB010).
--   * Personel kaydı silinirse yatağın planında sorumlu boş kalır, bakım sürer.
--
-- Bakım iş listesi (backend, GET): status = 'OUT_OF_SERVICE' olan yataklar; tarihi olanlar önce ve en
-- eski tarih başta. Ayrı bir tablo gerekmez: bir yatağın aynı anda tek bakım işi olabilir.
--
-- Bu migration backend değişikliğinden önce birleşebilir. Veri satırı EKLEMEZ.
-- =============================================================================

SELECT set_config('hms.trusted_op', 'migration', false);

ALTER TABLE hospital_beds
    ADD COLUMN maintenance_responsible_id uuid REFERENCES staff_members (id) ON DELETE SET NULL,
    ADD COLUMN maintenance_due_on         date,
    ADD CONSTRAINT ck_hospital_beds_maintenance
        CHECK (status = 'OUT_OF_SERVICE' OR (maintenance_responsible_id IS NULL AND maintenance_due_on IS NULL));

INSERT INTO field_rules (table_name, column_name, api_field, data_type, label_tr, label_en, required,
                         max_length, pattern, allowed_values, min_value, max_value, unique_mode, immutable, sort_order) VALUES
('hospital_beds', 'maintenance_responsible_id', 'maintenanceResponsibleId', 'uuid', 'Bakım sorumlusu', 'Responsible person',
 false, NULL, NULL, NULL, NULL, NULL, NULL, false, 5),
('hospital_beds', 'maintenance_due_on',         'maintenanceDueOn',         'date', 'Tahmini bitiş tarihi', 'Expected end date',
 false, NULL, NULL, NULL, NULL, NULL, NULL, false, 6);

-- Tek bir alan hatasını (HV001) field_rules ve validation_error_codes metinleriyle bildirir.
CREATE FUNCTION hms_raise_field_error(p_table text, p_column text, p_error text, p_extra_tr text DEFAULT NULL,
                                      p_extra_en text DEFAULT NULL) RETURNS void
    LANGUAGE plpgsql
    SET search_path = public, pg_temp
AS $$
BEGIN
    PERFORM hms_raise_validation(p_table, (
        SELECT jsonb_build_array(jsonb_build_object(
                   'field',     f.api_field,
                   'column',    f.column_name,
                   'dataType',  f.data_type,
                   'error',     e.code,
                   'message',   format(e.message_tr, f.label_tr, p_extra_tr),
                   'messageEn', format(e.message_en, f.label_en, p_extra_en)))
        FROM field_rules f, validation_error_codes e
        WHERE f.table_name = p_table AND f.column_name = p_column AND e.code = p_error));
END
$$;

-- Bir göreve yazılabilecek personel: kayıtlı ve hesabı kapatılmamış (doctors görünümündeki kuralla aynı).
CREATE FUNCTION hms_is_active_staff(p_staff_member_id uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path = public, pg_temp
AS $$
    SELECT EXISTS (SELECT 1 FROM staff_members s WHERE s.id = p_staff_member_id)
       AND NOT EXISTS (SELECT 1 FROM user_accounts a
                       WHERE a.staff_member_id = p_staff_member_id AND a.status = 'DEACTIVATED')
$$;

-- Yetki, durum ve alan denetimi; V19'daki durum kurallarından sonra çalışır.
CREATE FUNCTION hospital_beds_maintenance() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path = public, pg_temp
AS $$
DECLARE
    v_untrusted   boolean := hms_trusted_op() = '';
    v_responsible boolean := NEW.maintenance_responsible_id IS NOT NULL;
    v_due         boolean := NEW.maintenance_due_on IS NOT NULL;
BEGIN
    IF TG_OP = 'UPDATE' THEN
        v_responsible := NEW.maintenance_responsible_id IS DISTINCT FROM OLD.maintenance_responsible_id;
        v_due         := NEW.maintenance_due_on IS DISTINCT FROM OLD.maintenance_due_on;
    END IF;

    IF NEW.status <> 'OUT_OF_SERVICE' THEN
        IF (v_responsible AND NEW.maintenance_responsible_id IS NOT NULL) OR (v_due AND NEW.maintenance_due_on IS NOT NULL) THEN
            RAISE EXCEPTION USING ERRCODE = 'HB010', MESSAGE = 'BED_STATUS_CONFLICT: only an out-of-service bed has a maintenance plan';
        END IF;
        NEW.maintenance_responsible_id := NULL;
        NEW.maintenance_due_on := NULL;
        RETURN NEW;
    END IF;

    IF NOT (v_responsible OR v_due) THEN
        RETURN NEW;
    END IF;
    -- Personel silinince yabancı anahtar sorumluyu boşaltır; bu bir plan değişikliği değildir.
    IF TG_OP = 'UPDATE' AND v_untrusted
       AND (v_due OR NEW.maintenance_responsible_id IS NOT NULL
            OR EXISTS (SELECT 1 FROM staff_members s WHERE s.id = OLD.maintenance_responsible_id)) THEN
        PERFORM hms_require_permission('BED_STATUS_MANAGE');
    END IF;
    IF v_responsible AND NEW.maintenance_responsible_id IS NOT NULL
       AND NOT hms_is_active_staff(NEW.maintenance_responsible_id) THEN
        PERFORM hms_raise_field_error('hospital_beds', 'maintenance_responsible_id', 'NOT_ALLOWED',
                                      'hesabı açık personel', 'staff members with an active account');
    END IF;
    IF v_due AND NEW.maintenance_due_on < (now() AT TIME ZONE hms_hospital_time_zone())::date THEN
        PERFORM hms_raise_field_error('hospital_beds', 'maintenance_due_on', 'OUT_OF_RANGE');
    END IF;
    RETURN NEW;
END
$$;

CREATE TRIGGER trg_35_hospital_beds_maintenance BEFORE INSERT OR UPDATE ON hospital_beds
    FOR EACH ROW EXECUTE FUNCTION hospital_beds_maintenance();

UPDATE permissions
   SET description_tr = 'Boş yatağın durumunu değiştirme (müsait, temizlik bekliyor, gerekçeli kullanım dışı) ve bakımını planlama',
       description_en = 'Change the status of a bed without a patient (available, cleaning, out of service with a reason) and plan its maintenance'
 WHERE code = 'BED_STATUS_MANAGE';

SELECT set_config('hms.trusted_op', '', false);
