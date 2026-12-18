-- =============================================================================
-- HMS Community | Flyway migration V21
-- US-02 / US-05 (#323): Hekim (Physician) rolünün yanında ayrı bir Doktor (Doctor) rolü.
-- PO kararı, 18 Aralık 2026.
--
-- KOORDİNASYON NOTU: #323'e göre veri iş akışının V21'i hazırdır ama birleşmemiştir; uzak dallarda
-- yoktur. Bu dosya #323'te tarif edilen sözleşmeyi (roles.is_physician, rol 8 Doctor, Hekim'in
-- izinleri) birebir uygular. Veri iş akışının V21'i gelince ikisinden biri seçilmeli; iki farklı V21
-- aynı anda birleştirilmemelidir. Backend yalnızca roles.is_physician sütununa ve 'Doctor' koduna dayanır.
--
-- Model:
--   * roles.is_physician  rol hekim kategorisinde mi? Physician ve Doctor için true.
--   * Doctor, bu migration anında Hekim'in sahip olduğu izinlerin aynısıyla başlar. Sonrasında iki
--     rolün izinleri yönetici tarafından ayrı ayrı değiştirilebilir (US-05).
--   * Hekim kategorisindeki her rol: departmana atanabilir, doktor dizininde görünür, randevu verilebilir
--     (doctors görünümü), vardiya yazılabilir (hms_is_physician). Muayene, yatış ve not kuralları
--     personel kimliğine ve izinlere bakar; ayrıca değişiklik gerekmez.
--   * Hekim kategorisinden çıkan personel departmandan otomatik çıkarılır; Physician <-> Doctor
--     değişiminde departman ataması korunur.
--
-- Veri politikası: bu migration personel veya hesap satırı EKLEMEZ.
-- =============================================================================

SELECT set_config('hms.trusted_op', 'migration', false);

ALTER TABLE roles ADD COLUMN is_physician boolean NOT NULL DEFAULT false;
UPDATE roles SET is_physician = true WHERE code = 'Physician';

INSERT INTO roles (id, code, name_tr, name_en, sort_order, is_physician) VALUES
(8, 'Doctor', 'Doktor', 'Doctor', 8, true);

-- Doktor, Hekim'in bu andaki izinleriyle başlar.
INSERT INTO role_permissions (role_id, permission_id)
SELECT d.id, rp.permission_id
FROM role_permissions rp
JOIN roles p ON p.id = rp.role_id AND p.code = 'Physician'
CROSS JOIN roles d
WHERE d.code = 'Doctor'
ON CONFLICT DO NOTHING;

UPDATE hms_error_codes
   SET message_tr = 'Departmana yalnızca hekim kategorisindeki (Hekim veya Doktor) personel ve aktif departman atanabilir.',
       message_en = 'Only physician-category staff (Physician or Doctor) can be assigned, and only to an active department.',
       story      = 'US-05, US-02'
 WHERE sqlstate = 'HS004';

-- -----------------------------------------------------------------------------
-- Hekim kategorisi: tek doğruluk kaynağı roles.is_physician
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION hms_is_physician(p_staff_member_id uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path = public, pg_temp
AS $$
    SELECT EXISTS (SELECT 1
                   FROM staff_members s
                   JOIN roles r ON r.id = s.role_id
                   WHERE s.id = p_staff_member_id AND r.is_physician)
$$;

-- V1 ile aynı; yalnızca departmandan çıkarma kuralı hekim kategorisine bakar.
CREATE OR REPLACE FUNCTION staff_members_rules() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path = public, pg_temp
AS $$
DECLARE
    v_admin    smallint := (SELECT id FROM roles WHERE code = 'Administrator');
    v_previous text;
BEGIN
    IF TG_OP = 'INSERT' THEN
        RETURN NEW;
    END IF;

    -- Losing the Administrator role (role change or delete) must leave another active administrator.
    IF OLD.role_id = v_admin AND (TG_OP = 'DELETE' OR NEW.role_id IS DISTINCT FROM v_admin)
       AND EXISTS (SELECT 1 FROM user_accounts a WHERE a.staff_member_id = OLD.id AND a.status = 'ACTIVE') THEN
        PERFORM pg_advisory_xact_lock(7310001);
        IF NOT EXISTS (SELECT 1
                       FROM user_accounts a
                       JOIN staff_members s ON s.id = a.staff_member_id
                       WHERE a.status = 'ACTIVE' AND s.role_id = v_admin AND s.id <> OLD.id) THEN
            RAISE EXCEPTION USING ERRCODE = 'HS001', MESSAGE = 'LAST_ADMINISTRATOR';
        END IF;
    END IF;

    IF TG_OP = 'DELETE' THEN
        IF hms_trusted_op() = ''
           AND EXISTS (SELECT 1 FROM user_accounts a WHERE a.staff_member_id = OLD.id AND a.id = hms_actor_id()) THEN
            RAISE EXCEPTION USING ERRCODE = 'HS002', MESSAGE = 'SELF_DEACTIVATION: own staff record cannot be deleted';
        END IF;
        RETURN OLD;
    END IF;

    -- Hekim kategorisinden çıkan personel departmandan otomatik çıkar (silme olarak loglanır).
    IF (SELECT r.is_physician FROM roles r WHERE r.id = OLD.role_id)
       AND NOT coalesce((SELECT r.is_physician FROM roles r WHERE r.id = NEW.role_id), false) THEN
        v_previous := hms_trusted_op();
        PERFORM set_config('hms.trusted_op', 'system', true);
        DELETE FROM doctor_departments d WHERE d.staff_member_id = OLD.id;
        PERFORM set_config('hms.trusted_op', v_previous, true);
    END IF;
    RETURN NEW;
END
$$;

-- V1 ile aynı; yalnızca hekim kategorisi kontrolü değişir.
CREATE OR REPLACE FUNCTION doctor_departments_rules() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path = public, pg_temp
AS $$
BEGIN
    IF NOT EXISTS (SELECT 1
                   FROM staff_members s
                   JOIN roles r ON r.id = s.role_id
                   WHERE s.id = NEW.staff_member_id AND r.is_physician) THEN
        RAISE EXCEPTION USING
            ERRCODE = 'HS004',
            MESSAGE = 'DOCTOR_ASSIGNMENT_CONFLICT',
            DETAIL  = 'Only staff members with a physician role (Physician or Doctor) can be assigned to a department.';
    END IF;
    IF EXISTS (SELECT 1 FROM departments d WHERE d.id = NEW.department_id AND NOT d.is_active) THEN
        RAISE EXCEPTION USING
            ERRCODE = 'HS004',
            MESSAGE = 'DOCTOR_ASSIGNMENT_CONFLICT',
            DETAIL  = 'The department is inactive.';
    END IF;
    IF TG_OP = 'INSERT' OR NEW.department_id IS DISTINCT FROM OLD.department_id THEN
        NEW.assigned_at := now();
    ELSE
        NEW.assigned_at := OLD.assigned_at;
    END IF;
    RETURN NEW;
END
$$;

-- Doktor dizini ve randevu kuralı (HB002) bu görünümü kullanır; sütunlar V1 ile aynıdır.
CREATE OR REPLACE VIEW doctors AS
SELECT s.id,
       s.display_name,
       s.first_name,
       s.last_name,
       s.title,
       d.department_id,
       dep.name AS department
FROM staff_members s
JOIN roles r              ON r.id = s.role_id AND r.is_physician
JOIN doctor_departments d ON d.staff_member_id = s.id
JOIN departments dep      ON dep.id = d.department_id AND dep.is_active
WHERE NOT EXISTS (SELECT 1 FROM user_accounts a
                  WHERE a.staff_member_id = s.id AND a.status = 'DEACTIVATED');

SELECT set_config('hms.trusted_op', '', false);
