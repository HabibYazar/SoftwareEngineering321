-- =============================================================================
-- HMS Community | Flyway migration V22
-- Etkileşimli hastane haritası: kat, oda ve harita öğeleri.
--
--   * hospital_floors         bina + kat; haritanın ızgara boyutu ve iyimser kilit sürümü.
--   * hospital_rooms          servise bağlı oda; numarası kat içinde tekildir.
--   * facility_map_elements   haritadaki alan ve nesneler (servis, bölüm, oda, yatak, koridor, ortak alan,
--                             serbest alan). Koordinatlar ızgara birimidir; bir yatak ve bir oda haritada
--                             en çok bir kez bulunur.
--   * hospital_wards.department_id   servisin bağlı olduğu bölüm (isteğe bağlı).
--   * hospital_beds.room_id, last_cleaned_at, last_maintenance_at (isteğe bağlı bilgiler).
--
-- Yatak durumunun tek kaynağı hospital_beds.status olarak kalır; harita durum saklamaz. Servis katı da
-- ayrı bir sütun değildir, harita öğelerinden okunur.
--
-- Yetki: haritayı servis ve yatak yönetimi izni (WARD_MANAGE) düzenler; yeni izin eklenmez.
-- Geriye uyumluluk: var olan satırlar değişmez, yeni sütunların hepsi NULL kabul eder.
-- Veri politikası: bu migration kat, oda veya harita satırı EKLEMEZ.
-- =============================================================================

SELECT set_config('hms.trusted_op', 'migration', false);

INSERT INTO hms_error_codes (sqlstate, name, http_status, message_tr, message_en, story) VALUES
('HB013', 'MAP_PLACEMENT_CONFLICT', 409,
 'Yatak yalnızca kendi servisinin odasına yerleştirilebilir.',
 'A bed can only be placed in a room of its own ward.', 'US-24');

INSERT INTO audit_entity_types (id, code, table_name, description_tr) VALUES
(24, 'HOSPITAL_FLOOR', 'hospital_floors', 'Bina katı ve haritası'),
(25, 'HOSPITAL_ROOM',  'hospital_rooms',  'Hasta odası');

-- -----------------------------------------------------------------------------
-- 1. Katlar ve odalar
-- -----------------------------------------------------------------------------
CREATE TABLE hospital_floors (
    id            uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
    building      text        NOT NULL,
    name          text        NOT NULL,
    level         smallint    NOT NULL,
    grid_width    smallint    NOT NULL DEFAULT 64,
    grid_height   smallint    NOT NULL DEFAULT 36,
    element_count integer     NOT NULL DEFAULT 0,
    created_at    timestamptz NOT NULL DEFAULT now(),
    updated_at    timestamptz NOT NULL DEFAULT now(),
    version       bigint      NOT NULL DEFAULT 0,
    CONSTRAINT ck_hospital_floors_building CHECK (char_length(btrim(building)) BETWEEN 1 AND 80),
    CONSTRAINT ck_hospital_floors_name     CHECK (char_length(btrim(name)) BETWEEN 1 AND 80),
    CONSTRAINT ck_hospital_floors_level    CHECK (level BETWEEN -10 AND 100),
    CONSTRAINT ck_hospital_floors_grid     CHECK (grid_width BETWEEN 20 AND 200 AND grid_height BETWEEN 12 AND 150)
);
CREATE UNIQUE INDEX uq_hospital_floors_level ON hospital_floors (lower(building), level);

CREATE TABLE hospital_rooms (
    id         uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
    ward_id    uuid        NOT NULL REFERENCES hospital_wards (id) ON DELETE RESTRICT,
    floor_id   uuid        NOT NULL REFERENCES hospital_floors (id) ON DELETE RESTRICT,
    number     text        NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    version    bigint      NOT NULL DEFAULT 0,
    CONSTRAINT ck_hospital_rooms_number CHECK (char_length(btrim(number)) BETWEEN 1 AND 40),
    -- Ertelenir: iki odanın numarası aynı kayıtta yer değiştirebilir.
    CONSTRAINT uq_hospital_rooms_number UNIQUE (floor_id, number) DEFERRABLE INITIALLY DEFERRED
);
CREATE INDEX idx_hospital_rooms_ward ON hospital_rooms (ward_id);

ALTER TABLE hospital_wards
    ADD COLUMN department_id uuid REFERENCES departments (id) ON DELETE SET NULL;
CREATE INDEX idx_hospital_wards_department ON hospital_wards (department_id);

ALTER TABLE hospital_beds
    ADD COLUMN room_id             uuid REFERENCES hospital_rooms (id) ON DELETE SET NULL,
    ADD COLUMN last_cleaned_at     timestamptz,
    ADD COLUMN last_maintenance_at timestamptz;
CREATE INDEX idx_hospital_beds_room ON hospital_beds (room_id);

-- -----------------------------------------------------------------------------
-- 2. Harita öğeleri
-- -----------------------------------------------------------------------------
CREATE TABLE facility_map_elements (
    id            uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
    floor_id      uuid        NOT NULL REFERENCES hospital_floors (id) ON DELETE CASCADE,
    element_type  text        NOT NULL,
    shape         text        NOT NULL DEFAULT 'RECTANGLE',
    label         text,
    ward_id       uuid        REFERENCES hospital_wards (id) ON DELETE CASCADE,
    department_id uuid        REFERENCES departments (id) ON DELETE CASCADE,
    room_id       uuid        REFERENCES hospital_rooms (id) ON DELETE CASCADE,
    bed_id        uuid        REFERENCES hospital_beds (id) ON DELETE CASCADE,
    x             smallint    NOT NULL,
    y             smallint    NOT NULL,
    width         smallint    NOT NULL,
    height        smallint    NOT NULL,
    z_index       smallint    NOT NULL DEFAULT 0,
    CONSTRAINT ck_map_elements_type  CHECK (element_type IN
        ('WARD', 'DEPARTMENT', 'ROOM', 'BED', 'CORRIDOR', 'COMMON_AREA', 'CUSTOM_AREA')),
    CONSTRAINT ck_map_elements_shape CHECK (shape IN ('RECTANGLE', 'ELLIPSE')),
    CONSTRAINT ck_map_elements_label CHECK (label IS NULL OR char_length(label) BETWEEN 1 AND 80),
    CONSTRAINT ck_map_elements_box   CHECK (x >= 0 AND y >= 0 AND width BETWEEN 1 AND 200 AND height BETWEEN 1 AND 200),
    CONSTRAINT ck_map_elements_reference CHECK (CASE element_type
        WHEN 'WARD'       THEN ward_id IS NOT NULL AND room_id IS NULL AND bed_id IS NULL
        WHEN 'DEPARTMENT' THEN department_id IS NOT NULL AND room_id IS NULL AND bed_id IS NULL
        WHEN 'ROOM'       THEN room_id IS NOT NULL AND ward_id IS NOT NULL AND bed_id IS NULL
        WHEN 'BED'        THEN bed_id IS NOT NULL AND ward_id IS NOT NULL AND room_id IS NULL
        ELSE ward_id IS NULL AND department_id IS NULL AND room_id IS NULL AND bed_id IS NULL END),
    CONSTRAINT uq_map_elements_bed  UNIQUE (bed_id),
    CONSTRAINT uq_map_elements_room UNIQUE (room_id)
);
CREATE INDEX idx_map_elements_floor ON facility_map_elements (floor_id, z_index);
CREATE INDEX idx_map_elements_ward  ON facility_map_elements (ward_id) WHERE ward_id IS NOT NULL;

-- -----------------------------------------------------------------------------
-- 3. Kurallar
-- -----------------------------------------------------------------------------
-- Oda ataması servis yönetimidir ve oda yatağın servisinde olmalıdır. Yatak başka servise taşınınca odasını
-- ve haritadaki yerini kaybeder. Temizlik ve bakım zamanlarını yalnızca durum geçişi yazar.
CREATE FUNCTION hospital_beds_placement() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path = public, pg_temp
AS $$
DECLARE
    v_untrusted boolean := hms_trusted_op() = '';
BEGIN
    IF TG_OP = 'UPDATE' THEN
        IF NEW.ward_id IS DISTINCT FROM OLD.ward_id AND NEW.room_id IS NOT DISTINCT FROM OLD.room_id THEN
            NEW.room_id := NULL;
            DELETE FROM facility_map_elements e WHERE e.bed_id = OLD.id;
        END IF;
        IF v_untrusted THEN
            IF NEW.room_id IS DISTINCT FROM OLD.room_id THEN
                PERFORM hms_require_permission('WARD_MANAGE');
            END IF;
            NEW.last_cleaned_at     := OLD.last_cleaned_at;
            NEW.last_maintenance_at := OLD.last_maintenance_at;
        END IF;
        IF OLD.status = 'CLEANING' AND NEW.status = 'AVAILABLE' THEN
            NEW.last_cleaned_at := now();
        ELSIF OLD.status = 'OUT_OF_SERVICE' AND NEW.status <> 'OUT_OF_SERVICE' THEN
            NEW.last_maintenance_at := now();
        END IF;
    ELSIF v_untrusted THEN
        NEW.last_cleaned_at     := NULL;
        NEW.last_maintenance_at := NULL;
    END IF;
    IF NEW.room_id IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM hospital_rooms r WHERE r.id = NEW.room_id AND r.ward_id = NEW.ward_id) THEN
        RAISE EXCEPTION USING ERRCODE = 'HB013', MESSAGE = 'MAP_PLACEMENT_CONFLICT: the room belongs to another ward';
    END IF;
    RETURN NEW;
END
$$;

CREATE TRIGGER trg_25_hospital_beds_placement BEFORE INSERT OR UPDATE ON hospital_beds
    FOR EACH ROW EXECUTE FUNCTION hospital_beds_placement();

-- Durum geçişinin yan ürünü olan zamanlar denetim kaydına ayrı bir değişiklik olarak yazılmaz.
DROP TRIGGER trg_90_hospital_beds_audit ON hospital_beds;
CREATE TRIGGER trg_90_hospital_beds_audit AFTER INSERT OR UPDATE OR DELETE ON hospital_beds
    FOR EACH ROW EXECUTE FUNCTION audit_row_change('HOSPITAL_BED', 'id',
        'created_at,updated_at,version,status_changed_at,occupied,last_cleaned_at,last_maintenance_at');

CREATE TRIGGER trg_10_hospital_floors_guard BEFORE INSERT OR UPDATE OR DELETE ON hospital_floors
    FOR EACH ROW EXECUTE FUNCTION hms_guard('WARD_MANAGE', 'WARD_MANAGE', 'WARD_MANAGE');
CREATE TRIGGER trg_40_hospital_floors_touch BEFORE INSERT OR UPDATE ON hospital_floors
    FOR EACH ROW EXECUTE FUNCTION hms_touch();
-- version burada denetlenir: haritanın her kaydedilişi kat üzerinde tek bir olay bırakır.
CREATE TRIGGER trg_90_hospital_floors_audit AFTER INSERT OR UPDATE OR DELETE ON hospital_floors
    FOR EACH ROW EXECUTE FUNCTION audit_row_change('HOSPITAL_FLOOR', 'id', 'created_at,updated_at');

CREATE TRIGGER trg_10_hospital_rooms_guard BEFORE INSERT OR UPDATE OR DELETE ON hospital_rooms
    FOR EACH ROW EXECUTE FUNCTION hms_guard('WARD_MANAGE', 'WARD_MANAGE', 'WARD_MANAGE');
CREATE TRIGGER trg_40_hospital_rooms_touch BEFORE INSERT OR UPDATE ON hospital_rooms
    FOR EACH ROW EXECUTE FUNCTION hms_touch();
CREATE TRIGGER trg_90_hospital_rooms_audit AFTER INSERT OR UPDATE OR DELETE ON hospital_rooms
    FOR EACH ROW EXECUTE FUNCTION audit_row_change('HOSPITAL_ROOM', 'id', 'created_at,updated_at,version');

CREATE TRIGGER trg_10_map_elements_guard BEFORE INSERT OR UPDATE OR DELETE ON facility_map_elements
    FOR EACH ROW EXECUTE FUNCTION hms_guard('WARD_MANAGE', 'WARD_MANAGE', 'WARD_MANAGE');

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'hms_app') THEN
        GRANT SELECT, INSERT, UPDATE, DELETE ON hospital_floors, hospital_rooms, facility_map_elements TO hms_app;
    END IF;
END
$$;

SELECT set_config('hms.trusted_op', '', false);
