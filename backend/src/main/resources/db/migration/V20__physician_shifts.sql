-- =============================================================================
-- HMS Community | Flyway migration V20
-- US-25: hekim vardiya ve nöbetleri. PO kararı (18 Aralık 2026), Habib'in isteği.
--
-- Haftalık çalışma saatleri (physician_working_hours, V6/V14) gün içi aralıklardan oluşur ve
-- her hafta tekrar eder. Bu migration ondan BAĞIMSIZ, tarihli bir vardiya kaydı ekler:
--   * Bir vardiya tek satırdır: başlangıç ve bitiş tarih-saattir (timestamptz). Gece yarısını ve
--     birden fazla günü kapsayabilir; süre sınırı yoktur (24, 48, 72 saatlik nöbet tek kayıt).
--   * duration_hours başlangıç ve bitişten otomatik hesaplanır (saat, iki ondalık).
--   * Bitiş başlangıçtan sonra olmalıdır (HV001, END_BEFORE_START). Uçlar çeyrek saate hizalıdır.
--   * Aynı hekimin vardiyaları çakışamaz (HB011). Haftalık saatlerle üst üste binmesi serbesttir.
--   * Vardiya yalnızca hekime yazılır (HB012).
--   * Türler: ON_CALL (nöbet), DAY (gündüz vardiyası), NIGHT (gece vardiyası).
--
-- Randevu kuralı (HB004) artık iki kaynağa bakar: 15 dakikalık slot ya haftalık çalışma
-- saatlerinden birinin ya da vardiyalardan birinin tamamen içinde olmalıdır.
-- physician_available_periods() bir tarih aralığında hekimin müsait olduğu dönemleri (haftalık
-- saatler + vardiyalar, birleştirilmiş) döndürür; backend boş slotları bununla hesaplar.
--
-- Yetki: vardiyaları çalışma saatleri gibi DEPARTMENT_MANAGE yönetir (Yönetici). Her değişiklik
-- önceki/sonraki değerleriyle denetim kaydına yazılır (PHYSICIAN_SHIFT). Vardiya silinince o
-- aralıkta önceden verilmiş randevular silinmez.
--
-- Veri politikası: bu migration vardiya satırı EKLEMEZ.
-- =============================================================================

SELECT set_config('hms.trusted_op', 'migration', false);

INSERT INTO hms_error_codes (sqlstate, name, http_status, message_tr, message_en, story) VALUES
('HB011', 'SHIFT_OVERLAP', 400,
 'Hekimin vardiyaları birbiriyle çakışamaz.', 'A physician''s shifts must not overlap.', 'US-25'),
('HB012', 'SHIFT_STAFF_NOT_PHYSICIAN', 400,
 'Vardiya ve nöbet yalnızca hekime yazılabilir.', 'Shifts and on-call duty can only be assigned to physicians.', 'US-25');

UPDATE hms_error_codes
   SET message_tr = 'Randevu doktorun çalışma saatleri ve vardiyaları dışındadır.',
       message_en = 'The appointment is outside the physician''s working hours and shifts.',
       story      = 'US-11, US-13, US-25'
 WHERE sqlstate = 'HB004';

INSERT INTO validation_error_codes (code, message_tr, message_en) VALUES
('END_BEFORE_START', '%1$s başlangıç zamanından sonra olmalıdır.', '%1$s must be after the start time.');

INSERT INTO audit_entity_types (id, code, table_name, description_tr) VALUES
(23, 'PHYSICIAN_SHIFT', 'physician_shifts', 'Hekim vardiyası ve nöbeti');

-- -----------------------------------------------------------------------------
-- 1. Vardiyalar
-- -----------------------------------------------------------------------------
CREATE TABLE physician_shifts (
    id              uuid         PRIMARY KEY DEFAULT gen_random_uuid(),
    staff_member_id uuid         NOT NULL REFERENCES staff_members (id) ON DELETE CASCADE,
    shift_type      text         NOT NULL,
    starts_at       timestamptz  NOT NULL,
    ends_at         timestamptz  NOT NULL,
    duration_hours  numeric(8,2) GENERATED ALWAYS AS (round(extract(epoch FROM (ends_at - starts_at)) / 3600, 2)) STORED,
    note            text,
    created_at      timestamptz  NOT NULL DEFAULT now(),
    updated_at      timestamptz  NOT NULL DEFAULT now(),
    version         bigint       NOT NULL DEFAULT 0,
    CONSTRAINT ck_physician_shifts_type      CHECK (shift_type IN ('ON_CALL', 'DAY', 'NIGHT')),
    CONSTRAINT ck_physician_shifts_order     CHECK (ends_at > starts_at),
    CONSTRAINT ck_physician_shifts_alignment CHECK (
        mod(extract(epoch FROM starts_at), 900) = 0 AND mod(extract(epoch FROM ends_at), 900) = 0)
);
CREATE INDEX idx_physician_shifts_staff ON physician_shifts (staff_member_id, starts_at);

INSERT INTO field_rules (table_name, column_name, api_field, data_type, label_tr, label_en, required,
                         max_length, pattern, allowed_values, min_value, max_value, unique_mode, immutable, sort_order) VALUES
('physician_shifts', 'staff_member_id', 'physicianId', 'uuid',        'Hekim',              'Physician',  true,  NULL, NULL, NULL, NULL, NULL, NULL, false, 1),
('physician_shifts', 'shift_type',      'shiftType',   'text',        'Vardiya türü',       'Shift type', true,  NULL, NULL,
 ARRAY['ON_CALL', 'DAY', 'NIGHT'], NULL, NULL, NULL, false, 2),
('physician_shifts', 'starts_at',       'startsAt',    'timestamp with time zone', 'Başlangıç zamanı',   'Start time', true,  NULL, NULL, NULL, NULL, NULL, NULL, false, 3),
('physician_shifts', 'ends_at',         'endsAt',      'timestamp with time zone', 'Bitiş zamanı',       'End time',   true,  NULL, NULL, NULL, NULL, NULL, NULL, false, 4),
('physician_shifts', 'note',            'note',        'text',        'Not',                'Note',       false, 500,  NULL, NULL, NULL, NULL, NULL, false, 5);

-- Personel kaydı hekim mi? V21 (ayrı Doctor rolü) bu fonksiyonu hekim kategorisine genişletir.
CREATE FUNCTION hms_is_physician(p_staff_member_id uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path = public, pg_temp
AS $$
    SELECT EXISTS (SELECT 1
                   FROM staff_members s
                   JOIN roles r ON r.id = s.role_id
                   WHERE s.id = p_staff_member_id AND r.code = 'Physician')
$$;

-- Hekim, bitiş > başlangıç ve çakışma. Eşzamanlı iki yazma birbirini görmeden çakışan vardiya ekleyemez.
CREATE FUNCTION physician_shifts_rules() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path = public, pg_temp
AS $$
BEGIN
    IF EXISTS (SELECT 1 FROM staff_members s WHERE s.id = NEW.staff_member_id)
       AND NOT hms_is_physician(NEW.staff_member_id) THEN
        RAISE EXCEPTION USING ERRCODE = 'HB012', MESSAGE = 'SHIFT_STAFF_NOT_PHYSICIAN';
    END IF;
    IF NEW.starts_at IS NULL OR NEW.ends_at IS NULL OR NEW.staff_member_id IS NULL THEN
        RETURN NEW;   -- eksik alanı hms_validate_row (HV001, REQUIRED) bildirir
    END IF;
    IF NEW.ends_at <= NEW.starts_at THEN
        PERFORM hms_raise_validation('physician_shifts', (
            SELECT jsonb_build_array(jsonb_build_object(
                       'field',     'endsAt',
                       'column',    'ends_at',
                       'dataType',  'timestamp with time zone',
                       'error',     'END_BEFORE_START',
                       'message',   format(e.message_tr, 'Bitiş zamanı'),
                       'messageEn', format(e.message_en, 'End time')))
            FROM validation_error_codes e
            WHERE e.code = 'END_BEFORE_START'));
    END IF;
    PERFORM pg_advisory_xact_lock(7310020, hashtext(NEW.staff_member_id::text));
    IF EXISTS (SELECT 1
               FROM physician_shifts s
               WHERE s.staff_member_id = NEW.staff_member_id
                 AND s.id <> NEW.id
                 AND s.starts_at < NEW.ends_at
                 AND NEW.starts_at < s.ends_at) THEN
        RAISE EXCEPTION USING ERRCODE = 'HB011', MESSAGE = 'SHIFT_OVERLAP';
    END IF;
    RETURN NEW;
END
$$;

CREATE TRIGGER trg_10_physician_shifts_guard BEFORE INSERT OR UPDATE OR DELETE ON physician_shifts
    FOR EACH ROW EXECUTE FUNCTION hms_guard('DEPARTMENT_MANAGE', 'DEPARTMENT_MANAGE', 'DEPARTMENT_MANAGE');
CREATE TRIGGER trg_20_physician_shifts_rules BEFORE INSERT OR UPDATE ON physician_shifts
    FOR EACH ROW EXECUTE FUNCTION physician_shifts_rules();
CREATE TRIGGER trg_30_physician_shifts_validate BEFORE INSERT OR UPDATE ON physician_shifts
    FOR EACH ROW EXECUTE FUNCTION hms_validate_row();
CREATE TRIGGER trg_40_physician_shifts_touch BEFORE INSERT OR UPDATE ON physician_shifts
    FOR EACH ROW EXECUTE FUNCTION hms_touch();
CREATE TRIGGER trg_90_physician_shifts_audit AFTER INSERT OR UPDATE OR DELETE ON physician_shifts
    FOR EACH ROW EXECUTE FUNCTION audit_row_change('PHYSICIAN_SHIFT', 'id', 'created_at,updated_at,version,duration_hours');

-- -----------------------------------------------------------------------------
-- 2. Randevu kuralı: haftalık saatler VEYA vardiya (gövdenin geri kalanı V6 ile aynıdır)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION appointments_slot_rules() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path = public, pg_temp
AS $$
DECLARE
    v_local timestamp := NEW.starts_at AT TIME ZONE hms_hospital_time_zone();
BEGIN
    IF TG_OP = 'UPDATE' AND NEW.starts_at = OLD.starts_at THEN
        RETURN NEW;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM doctors d WHERE d.id = NEW.physician_id) THEN
        RAISE EXCEPTION USING ERRCODE = 'HB002', MESSAGE = 'PHYSICIAN_NOT_BOOKABLE';
    END IF;
    IF NEW.starts_at <= now() THEN
        RAISE EXCEPTION USING ERRCODE = 'HB003', MESSAGE = 'APPOINTMENT_IN_PAST';
    END IF;
    IF NOT EXISTS (SELECT 1
                   FROM physician_working_hours w
                   WHERE w.staff_member_id = NEW.physician_id
                     AND w.day_of_week = extract(isodow FROM v_local)
                     AND v_local >= v_local::date + w.starts_at
                     AND v_local + interval '15 minutes' <= v_local::date + w.ends_at)
       AND NOT EXISTS (SELECT 1
                       FROM physician_shifts s
                       WHERE s.staff_member_id = NEW.physician_id
                         AND s.starts_at <= NEW.starts_at
                         AND NEW.starts_at + interval '15 minutes' <= s.ends_at) THEN
        RAISE EXCEPTION USING ERRCODE = 'HB004', MESSAGE = 'OUTSIDE_WORKING_HOURS';
    END IF;
    RETURN NEW;
END
$$;

-- -----------------------------------------------------------------------------
-- 3. Müsaitlik: [p_from, p_to) içinde haftalık saatler ve vardiyalar, birleşik dönemler
-- -----------------------------------------------------------------------------
CREATE FUNCTION physician_available_periods(p_physician_id uuid, p_from timestamptz, p_to timestamptz)
    RETURNS TABLE (starts_at timestamptz, ends_at timestamptz)
    LANGUAGE sql STABLE
    SET search_path = public, pg_temp
AS $$
    WITH periods AS (
        SELECT tstzrange((d::date + w.starts_at) AT TIME ZONE hms_hospital_time_zone(),
                         (d::date + w.ends_at)   AT TIME ZONE hms_hospital_time_zone(), '[)') AS r
        FROM generate_series((p_from AT TIME ZONE hms_hospital_time_zone())::date::timestamp,
                             (p_to   AT TIME ZONE hms_hospital_time_zone())::date::timestamp,
                             interval '1 day') AS d
        JOIN physician_working_hours w
          ON w.staff_member_id = p_physician_id
         AND w.day_of_week = extract(isodow FROM d)
        UNION ALL
        SELECT tstzrange(s.starts_at, s.ends_at, '[)')
        FROM physician_shifts s
        WHERE s.staff_member_id = p_physician_id
          AND s.starts_at < p_to
          AND s.ends_at > p_from
    )
    SELECT lower(m), upper(m)
    FROM unnest(CASE WHEN p_from < p_to
                     THEN (SELECT range_agg(p.r * tstzrange(p_from, p_to, '[)')) FROM periods p)
                END) AS m
    ORDER BY 1
$$;

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'hms_app') THEN
        GRANT SELECT, INSERT, UPDATE, DELETE ON physician_shifts TO hms_app;
    END IF;
END
$$;

SELECT set_config('hms.trusted_op', '', false);
