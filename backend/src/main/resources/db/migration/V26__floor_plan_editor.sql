-- =============================================================================
-- HMS Community | Flyway migration V26
-- Floor plan editor: buildings, polygon boundaries, logical zones and bed orientation.
--
--   * hospital_buildings       named buildings with an administrator-defined order. Floors now reference
--                              a building (hospital_floors.building_id). hospital_floors.building is kept as
--                              a read-only mirror of the building name so existing queries keep working;
--                              a floor inserted with only a building name is attached to that building
--                              (created if needed) for backwards compatibility.
--   * facility_map_elements    element types are reduced to four concepts:
--                                ZONE   logical area (district) drawn as a translucent overlay. Category
--                                       WARD / DEPARTMENT / CORRIDOR / WAITING / STORAGE / RESTRICTED /
--                                       CLINICAL / OTHER. May link a ward or a department. A zone contains
--                                       rooms geometrically; it never changes a room, bed or ward.
--                                ROOM   physical patient room (hospital_rooms), as before.
--                                SPACE  physical space that is not a ward room: corridor, waiting area,
--                                       storage, stairs, lift, office, restroom, utility or other.
--                                BED    an existing hospital_beds row, as before (at most one location).
--                              Existing rows are converted: WARD/DEPARTMENT/CUSTOM_AREA -> ZONE,
--                              CORRIDOR/COMMON_AREA -> SPACE.
--                              New columns: points (polygon vertices in grid units), category, color,
--                              rotation (beds only).
--
-- Bed status keeps a single source of truth: hospital_beds.status. The map never stores a status.
-- Authorisation is unchanged: WARD_MANAGE edits buildings, floors and maps (triggers below).
-- Data policy: no building, floor, room, bed or map rows are created by this migration other than the
-- buildings derived from existing hospital_floors.building values.
-- =============================================================================

SELECT set_config('hms.trusted_op', 'migration', false);

INSERT INTO audit_entity_types (id, code, table_name, description_tr) VALUES
(26, 'HOSPITAL_BUILDING', 'hospital_buildings', 'Hastane binası');

-- -----------------------------------------------------------------------------
-- 1. Buildings
-- -----------------------------------------------------------------------------
CREATE TABLE hospital_buildings (
    id         uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
    name       text        NOT NULL,
    sort_order integer     NOT NULL DEFAULT 0,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    version    bigint      NOT NULL DEFAULT 0,
    CONSTRAINT ck_hospital_buildings_name CHECK (char_length(btrim(name)) BETWEEN 1 AND 80),
    CONSTRAINT ck_hospital_buildings_sort CHECK (sort_order BETWEEN 0 AND 10000)
);
CREATE UNIQUE INDEX uq_hospital_buildings_name ON hospital_buildings (lower(name));

INSERT INTO hospital_buildings (name, sort_order)
SELECT b.building, (row_number() OVER (ORDER BY lower(b.building)) - 1)::integer
FROM (SELECT DISTINCT ON (lower(btrim(building))) btrim(building) AS building
      FROM hospital_floors ORDER BY lower(btrim(building)), building) AS b;

ALTER TABLE hospital_floors ADD COLUMN building_id uuid REFERENCES hospital_buildings (id) ON DELETE RESTRICT;

ALTER TABLE hospital_floors DISABLE TRIGGER USER;
UPDATE hospital_floors f SET building_id = b.id, building = b.name
  FROM hospital_buildings b WHERE lower(b.name) = lower(btrim(f.building));
ALTER TABLE hospital_floors ENABLE TRIGGER USER;

ALTER TABLE hospital_floors ALTER COLUMN building_id SET NOT NULL;
CREATE UNIQUE INDEX uq_hospital_floors_building_level ON hospital_floors (building_id, level);

-- The floor follows its building: building_id wins; a name alone finds (or creates) the building.
CREATE FUNCTION hospital_floors_building() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path = public, pg_temp
AS $$
DECLARE
    v_name text := nullif(btrim(coalesce(NEW.building, '')), '');
    v_id   uuid;
BEGIN
    IF NEW.building_id IS NULL
       OR (TG_OP = 'UPDATE' AND NEW.building_id IS NOT DISTINCT FROM OLD.building_id
           AND NEW.building IS DISTINCT FROM OLD.building
           AND NOT EXISTS (SELECT 1 FROM hospital_buildings b WHERE b.id = NEW.building_id AND b.name = NEW.building)) THEN
        IF v_name IS NOT NULL THEN
            SELECT id INTO v_id FROM hospital_buildings WHERE lower(name) = lower(v_name);
            IF v_id IS NULL THEN
                INSERT INTO hospital_buildings (name, sort_order)
                VALUES (v_name, coalesce((SELECT max(sort_order) + 1 FROM hospital_buildings), 0))
                RETURNING id INTO v_id;
            END IF;
            NEW.building_id := v_id;
        END IF;
    END IF;
    SELECT name INTO NEW.building FROM hospital_buildings WHERE id = NEW.building_id;
    RETURN NEW;
END
$$;

CREATE TRIGGER trg_15_hospital_floors_building BEFORE INSERT OR UPDATE ON hospital_floors
    FOR EACH ROW EXECUTE FUNCTION hospital_floors_building();

-- Renaming a building renames the mirror on its floors.
CREATE FUNCTION hospital_buildings_rename() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path = public, pg_temp
AS $$
BEGIN
    IF NEW.name IS DISTINCT FROM OLD.name THEN
        UPDATE hospital_floors SET building = NEW.name WHERE building_id = NEW.id AND building IS DISTINCT FROM NEW.name;
    END IF;
    RETURN NULL;
END
$$;

CREATE TRIGGER trg_10_hospital_buildings_guard BEFORE INSERT OR UPDATE OR DELETE ON hospital_buildings
    FOR EACH ROW EXECUTE FUNCTION hms_guard('WARD_MANAGE', 'WARD_MANAGE', 'WARD_MANAGE');
CREATE TRIGGER trg_40_hospital_buildings_touch BEFORE INSERT OR UPDATE ON hospital_buildings
    FOR EACH ROW EXECUTE FUNCTION hms_touch();
CREATE TRIGGER trg_50_hospital_buildings_rename AFTER UPDATE ON hospital_buildings
    FOR EACH ROW EXECUTE FUNCTION hospital_buildings_rename();
CREATE TRIGGER trg_90_hospital_buildings_audit AFTER INSERT OR UPDATE OR DELETE ON hospital_buildings
    FOR EACH ROW EXECUTE FUNCTION audit_row_change('HOSPITAL_BUILDING', 'id', 'created_at,updated_at');

-- -----------------------------------------------------------------------------
-- 2. Map elements: zones, spaces, polygons and orientation
-- -----------------------------------------------------------------------------
ALTER TABLE facility_map_elements
    DROP CONSTRAINT ck_map_elements_type,
    DROP CONSTRAINT ck_map_elements_shape,
    DROP CONSTRAINT ck_map_elements_reference,
    ADD COLUMN category text,
    ADD COLUMN color    text,
    ADD COLUMN points   jsonb,
    ADD COLUMN rotation smallint NOT NULL DEFAULT 0;

ALTER TABLE facility_map_elements DISABLE TRIGGER USER;
UPDATE facility_map_elements SET category = CASE element_type
        WHEN 'WARD' THEN 'WARD' WHEN 'DEPARTMENT' THEN 'DEPARTMENT' WHEN 'CUSTOM_AREA' THEN 'OTHER'
        WHEN 'CORRIDOR' THEN 'CORRIDOR' WHEN 'COMMON_AREA' THEN 'WAITING' END,
    element_type = CASE WHEN element_type IN ('WARD', 'DEPARTMENT', 'CUSTOM_AREA') THEN 'ZONE' ELSE 'SPACE' END
WHERE element_type IN ('WARD', 'DEPARTMENT', 'CUSTOM_AREA', 'CORRIDOR', 'COMMON_AREA');
ALTER TABLE facility_map_elements ENABLE TRIGGER USER;

ALTER TABLE facility_map_elements
    ADD CONSTRAINT ck_map_elements_type CHECK (element_type IN ('ZONE', 'ROOM', 'SPACE', 'BED')),
    ADD CONSTRAINT ck_map_elements_shape CHECK (shape IN ('RECTANGLE', 'ELLIPSE', 'POLYGON')),
    ADD CONSTRAINT ck_map_elements_points CHECK ((shape = 'POLYGON') = (points IS NOT NULL)
        AND (points IS NULL OR (jsonb_typeof(points) = 'array' AND jsonb_array_length(points) BETWEEN 3 AND 200))),
    ADD CONSTRAINT ck_map_elements_rotation CHECK (rotation BETWEEN 0 AND 359 AND (rotation = 0 OR element_type = 'BED')),
    ADD CONSTRAINT ck_map_elements_color CHECK (color IS NULL OR color ~ '^#[0-9a-f]{6}$'),
    ADD CONSTRAINT ck_map_elements_category CHECK (CASE element_type
        WHEN 'ZONE'  THEN category IN ('WARD', 'DEPARTMENT', 'CORRIDOR', 'WAITING', 'STORAGE', 'RESTRICTED', 'CLINICAL', 'OTHER')
        WHEN 'SPACE' THEN category IN ('CORRIDOR', 'WAITING', 'STORAGE', 'UTILITY', 'STAIRS', 'ELEVATOR', 'OFFICE', 'RESTROOM', 'OTHER')
        ELSE category IS NULL END),
    ADD CONSTRAINT ck_map_elements_reference CHECK (CASE element_type
        WHEN 'ZONE'  THEN room_id IS NULL AND bed_id IS NULL AND NOT (ward_id IS NOT NULL AND department_id IS NOT NULL)
                          AND (category <> 'WARD' OR ward_id IS NOT NULL) AND (category <> 'DEPARTMENT' OR department_id IS NOT NULL)
        WHEN 'ROOM'  THEN room_id IS NOT NULL AND ward_id IS NOT NULL AND bed_id IS NULL AND department_id IS NULL
        WHEN 'BED'   THEN bed_id IS NOT NULL AND ward_id IS NOT NULL AND room_id IS NULL AND department_id IS NULL
        ELSE ward_id IS NULL AND department_id IS NULL AND room_id IS NULL AND bed_id IS NULL END);

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'hms_app') THEN
        GRANT SELECT, INSERT, UPDATE, DELETE ON hospital_buildings TO hms_app;
    END IF;
END
$$;

SELECT set_config('hms.trusted_op', '', false);
