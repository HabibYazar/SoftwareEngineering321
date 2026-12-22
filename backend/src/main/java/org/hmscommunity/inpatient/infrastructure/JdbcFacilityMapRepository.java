package org.hmscommunity.inpatient.infrastructure;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.function.Supplier;
import org.hmscommunity.common.persistence.DatabaseAccess;
import org.hmscommunity.common.persistence.PostgresErrors;
import org.hmscommunity.inpatient.application.BedCounts;
import org.hmscommunity.inpatient.application.FacilityMap.BedAdmission;
import org.hmscommunity.inpatient.application.FacilityMap.BedDetails;
import org.hmscommunity.inpatient.application.FacilityMap.BedState;
import org.hmscommunity.inpatient.application.FacilityMap.Building;
import org.hmscommunity.inpatient.application.FacilityMap.Element;
import org.hmscommunity.inpatient.application.FacilityMap.ElementType;
import org.hmscommunity.inpatient.application.FacilityMap.Floor;
import org.hmscommunity.inpatient.application.FacilityMap.Point;
import org.hmscommunity.inpatient.application.FacilityMap.Shape;
import org.hmscommunity.inpatient.application.FacilityMapLayout.PlacedElement;
import org.hmscommunity.inpatient.application.FacilityMapRepository;
import org.hmscommunity.inpatient.domain.BedStatus;
import org.hmscommunity.security.AuthenticatedStaff;
import org.springframework.dao.DataAccessException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

/** {@link FacilityMapRepository} için PostgreSQL uygulaması (V22). Yerleşim küme sorgularıyla, tek işlemde yazılır. */
@Repository
class JdbcFacilityMapRepository implements FacilityMapRepository {

    private static final String FLOOR = """
            SELECT f.id, f.building_id, b.name AS building, f.name, f.level, f.grid_width, f.grid_height, f.element_count, f.version,
                   f.updated_at
            FROM hospital_floors f JOIN hospital_buildings b ON b.id = f.building_id
            """;
    private static final String BUILDING = """
            SELECT b.id, b.name, b.sort_order, b.version, (SELECT count(*) FROM hospital_floors f WHERE f.building_id = b.id) AS floor_count
            FROM hospital_buildings b
            """;
    private static final TypeReference<List<Point>> POINTS = new TypeReference<>() { };

    private final DatabaseAccess database;
    private final ObjectMapper json;

    JdbcFacilityMapRepository(DatabaseAccess database, ObjectMapper json) {
        this.database = database;
        this.json = json;
    }

    @Override
    public List<Building> buildings() {
        return database.jdbc().sql(BUILDING + "ORDER BY b.sort_order, b.name COLLATE \"tr-TR-x-icu\", b.id")
            .query(JdbcFacilityMapRepository::buildingRow).list();
    }

    @Override
    public Optional<Building> building(UUID buildingId) {
        return database.jdbc().sql(BUILDING + "WHERE b.id = ?").param(buildingId).query(JdbcFacilityMapRepository::buildingRow).optional();
    }

    @Override
    public Optional<Building> buildingNamed(String name) {
        return database.jdbc().sql(BUILDING + "WHERE lower(b.name) = lower(?)").param(name)
            .query(JdbcFacilityMapRepository::buildingRow).optional();
    }

    @Override
    public boolean buildingNameTaken(String name, UUID exceptBuildingId) {
        return database.jdbc().sql("SELECT EXISTS (SELECT 1 FROM hospital_buildings WHERE lower(name) = lower(?) AND id IS DISTINCT FROM ?)")
            .params(name, exceptBuildingId).query(Boolean.class).single();
    }

    @Override
    public UUID createBuilding(String name, AuthenticatedStaff actor) {
        return write(actor, () -> database.jdbc().sql("""
                INSERT INTO hospital_buildings (name, sort_order)
                VALUES (?, coalesce((SELECT max(sort_order) + 1 FROM hospital_buildings), 0)) RETURNING id
                """).param(name).query(UUID.class).single());
    }

    @Override
    public boolean renameBuilding(UUID buildingId, String name, long version, AuthenticatedStaff actor) {
        return write(actor, () -> database.jdbc()
            .sql("UPDATE hospital_buildings SET name = ?, version = version + 1 WHERE id = ? AND version = ?")
            .params(name, buildingId, version).update()) == 1;
    }

    @Override
    public void reorderBuildings(List<UUID> buildingIds, AuthenticatedStaff actor) {
        write(actor, () -> database.jdbc().sql("""
                UPDATE hospital_buildings b SET sort_order = o.position::integer - 1, version = b.version + 1
                FROM unnest(CAST(? AS uuid[])) WITH ORDINALITY AS o (id, position)
                WHERE b.id = o.id AND b.sort_order <> o.position - 1
                """).param(buildingIds.toArray(UUID[]::new)).update());
    }

    @Override
    public void deleteBuilding(UUID buildingId, AuthenticatedStaff actor) {
        write(actor, () -> database.jdbc().sql("DELETE FROM hospital_buildings WHERE id = ?").param(buildingId).update());
    }

    @Override
    public List<Floor> floors() {
        return database.jdbc().sql(FLOOR + "ORDER BY b.sort_order, b.name COLLATE \"tr-TR-x-icu\", f.level")
            .query(JdbcFacilityMapRepository::floorRow).list();
    }

    @Override
    public Optional<Floor> floor(UUID floorId) {
        return database.jdbc().sql(FLOOR + "WHERE f.id = ?").param(floorId).query(JdbcFacilityMapRepository::floorRow).optional();
    }

    @Override
    public Optional<Floor> lockFloor(UUID floorId) {
        return database.jdbc().sql(FLOOR + "WHERE f.id = ? FOR UPDATE OF f").param(floorId).query(JdbcFacilityMapRepository::floorRow).optional();
    }

    @Override
    public boolean floorLevelTaken(UUID buildingId, int level, UUID exceptFloorId) {
        return database.jdbc().sql("""
                SELECT EXISTS (SELECT 1 FROM hospital_floors WHERE building_id = ? AND level = ? AND id IS DISTINCT FROM ?)
                """).params(buildingId, level, exceptFloorId).query(Boolean.class).single();
    }

    @Override
    public UUID createFloor(UUID buildingId, String name, int level, int gridWidth, int gridHeight, AuthenticatedStaff actor) {
        return write(actor, () -> database.jdbc().sql("""
                INSERT INTO hospital_floors (building_id, name, level, grid_width, grid_height) VALUES (?, ?, ?, ?, ?) RETURNING id
                """).params(buildingId, name, level, gridWidth, gridHeight).query(UUID.class).single());
    }

    @Override
    public boolean updateFloor(UUID floorId, UUID buildingId, String name, int level, long version, AuthenticatedStaff actor) {
        return write(actor, () -> database.jdbc().sql("""
                UPDATE hospital_floors SET building_id = ?, name = ?, level = ?, version = version + 1 WHERE id = ? AND version = ?
                """).params(buildingId, name, level, floorId, version).update()) == 1;
    }

    @Override
    public void deleteFloor(UUID floorId, AuthenticatedStaff actor) {
        write(actor, () -> database.jdbc().sql("DELETE FROM hospital_floors WHERE id = ?").param(floorId).update());
    }

    @Override
    public List<Element> elements(UUID floorId) {
        return database.jdbc().sql("""
                SELECT e.id, e.element_type, e.shape, e.x, e.y, e.width, e.height, e.points::text AS points, e.rotation, e.category,
                       e.color, e.ward_id, w.name AS ward_name,
                       e.department_id, d.name AS department_name, coalesce(e.room_id, b.room_id) AS room_id, e.bed_id,
                       coalesce(CASE e.element_type WHEN 'ROOM' THEN r.number WHEN 'BED' THEN b.label END, e.label, w.name, d.name) AS label,
                       b.status, b.status_reason, b.status_changed_at,
                       c.available, c.occupied, c.cleaning, c.out_of_service
                FROM facility_map_elements e
                LEFT JOIN hospital_wards w ON w.id = e.ward_id
                LEFT JOIN departments d ON d.id = e.department_id
                LEFT JOIN hospital_rooms r ON r.id = e.room_id
                LEFT JOIN hospital_beds b ON b.id = e.bed_id
                LEFT JOIN (SELECT room_id, count(*) FILTER (WHERE status = 'AVAILABLE') AS available,
                                  count(*) FILTER (WHERE status = 'OCCUPIED') AS occupied,
                                  count(*) FILTER (WHERE status = 'CLEANING') AS cleaning,
                                  count(*) FILTER (WHERE status = 'OUT_OF_SERVICE') AS out_of_service
                           FROM hospital_beds WHERE room_id IS NOT NULL GROUP BY room_id) c ON c.room_id = e.room_id
                WHERE e.floor_id = ? ORDER BY e.z_index, e.id
                """).param(floorId).query(this::elementRow).list();
    }

    @Override
    public Set<UUID> existingWards(Set<UUID> ids) {
        return matching("SELECT id FROM hospital_wards WHERE id = ANY (?)", ids);
    }

    @Override
    public Set<UUID> existingDepartments(Set<UUID> ids) {
        return matching("SELECT id FROM departments WHERE is_active AND id = ANY (?)", ids);
    }

    @Override
    public Map<UUID, UUID> wardsOfBeds(Set<UUID> bedIds) {
        Map<UUID, UUID> result = new HashMap<>();
        database.jdbc().sql("SELECT id, ward_id FROM hospital_beds WHERE id = ANY (?)").param(array(bedIds))
            .query(row -> {
                result.put(row.getObject("id", UUID.class), row.getObject("ward_id", UUID.class));
            });
        return result;
    }

    @Override
    public Set<UUID> bedsOnOtherFloors(UUID floorId, Set<UUID> bedIds) {
        return new HashSet<>(database.jdbc().sql("SELECT bed_id FROM facility_map_elements WHERE bed_id = ANY (?) AND floor_id <> ?")
            .param(array(bedIds)).param(floorId).query(UUID.class).list());
    }

    @Override
    public Set<UUID> roomsOnOtherFloors(UUID floorId, Set<UUID> roomIds) {
        return new HashSet<>(database.jdbc().sql("SELECT id FROM hospital_rooms WHERE id = ANY (?) AND floor_id <> ?")
            .param(array(roomIds)).param(floorId).query(UUID.class).list());
    }

    @Override
    public void replaceLayout(UUID floorId, int gridWidth, int gridHeight, List<PlacedElement> elements, AuthenticatedStaff actor) {
        String layout = toJson(elements);
        write(actor, () -> {
            JdbcClient jdbc = database.jdbc();
            jdbc.sql("DELETE FROM facility_map_elements WHERE floor_id = ?").param(floorId).update();
            // Odası değişen yatak önce boşa alınır: yeni oda henüz yoktur, eski odanın servisi değişiyor olabilir.
            jdbc.sql("""
                    UPDATE hospital_beds b SET room_id = NULL
                    FROM hospital_rooms r
                    WHERE r.id = b.room_id AND r.floor_id = :floor AND b.room_id IS DISTINCT FROM (
                        SELECT e."roomId" FROM jsonb_to_recordset(CAST(:layout AS jsonb)) AS e ("bedId" uuid, "roomId" uuid)
                        WHERE e."bedId" = b.id)
                    """).param("floor", floorId).param("layout", layout).update();
            jdbc.sql("""
                    DELETE FROM hospital_rooms r WHERE r.floor_id = :floor AND NOT EXISTS (
                        SELECT 1 FROM jsonb_to_recordset(CAST(:layout AS jsonb)) AS e (id uuid, type text)
                        WHERE e.type = 'ROOM' AND e.id = r.id)
                    """).param("floor", floorId).param("layout", layout).update();
            jdbc.sql("""
                    UPDATE hospital_rooms r SET ward_id = e."wardId", number = e.label, version = r.version + 1
                    FROM jsonb_to_recordset(CAST(:layout AS jsonb)) AS e (id uuid, type text, "wardId" uuid, label text)
                    WHERE e.type = 'ROOM' AND e.id = r.id AND (r.ward_id, r.number) IS DISTINCT FROM (e."wardId", e.label)
                    """).param("layout", layout).update();
            jdbc.sql("""
                    INSERT INTO hospital_rooms (id, ward_id, floor_id, number)
                    SELECT e.id, e."wardId", :floor, e.label
                    FROM jsonb_to_recordset(CAST(:layout AS jsonb)) AS e (id uuid, type text, "wardId" uuid, label text)
                    WHERE e.type = 'ROOM' AND NOT EXISTS (SELECT 1 FROM hospital_rooms x WHERE x.id = e.id)
                    """).param("floor", floorId).param("layout", layout).update();
            jdbc.sql("""
                    INSERT INTO facility_map_elements (id, floor_id, element_type, shape, label, category, color, ward_id, department_id,
                                                       room_id, bed_id, x, y, width, height, points, rotation, z_index)
                    SELECT e.id, :floor, e.type, e.shape, e.label, e.category, e.color, e."wardId", e."departmentId",
                           CASE e.type WHEN 'ROOM' THEN e.id END, e."bedId", e.x, e.y, e.width, e.height, e.points, e.rotation, e."zIndex"
                    FROM jsonb_to_recordset(CAST(:layout AS jsonb)) AS e (id uuid, type text, shape text, label text, category text,
                         color text, "wardId" uuid, "departmentId" uuid, "bedId" uuid, x smallint, y smallint, width smallint,
                         height smallint, points jsonb, rotation smallint, "zIndex" smallint)
                    """).param("floor", floorId).param("layout", layout).update();
            jdbc.sql("""
                    UPDATE hospital_beds b SET room_id = e."roomId"
                    FROM jsonb_to_recordset(CAST(:layout AS jsonb)) AS e ("bedId" uuid, "roomId" uuid)
                    WHERE e."bedId" = b.id AND b.room_id IS DISTINCT FROM e."roomId"
                    """).param("layout", layout).update();
            return jdbc.sql("""
                    UPDATE hospital_floors SET grid_width = ?, grid_height = ?, element_count = ?, version = version + 1 WHERE id = ?
                    """).params(gridWidth, gridHeight, elements.size(), floorId).update();
        });
    }

    @Override
    public Optional<BedDetails> bed(UUID bedId) {
        return database.jdbc().sql("""
                SELECT b.id, b.label, b.ward_id, w.name AS ward_name, d.name AS department, b.room_id, r.number AS room_number,
                       f.name AS floor_name, f.building, b.status, b.status_reason, b.status_changed_at, b.last_cleaned_at,
                       b.last_maintenance_at, b.version, a.id AS admission_id, a.patient_id, a.admitted_at,
                       p.first_name || ' ' || p.last_name AS patient_name
                FROM hospital_beds b
                JOIN hospital_wards w ON w.id = b.ward_id
                LEFT JOIN departments d ON d.id = w.department_id
                LEFT JOIN hospital_rooms r ON r.id = b.room_id
                LEFT JOIN facility_map_elements e ON e.bed_id = b.id
                LEFT JOIN hospital_floors f ON f.id = coalesce(r.floor_id, e.floor_id)
                LEFT JOIN admissions a ON a.bed_id = b.id AND a.discharged_at IS NULL
                LEFT JOIN patients p ON p.id = a.patient_id
                WHERE b.id = ?
                """).param(bedId).query(JdbcFacilityMapRepository::bedRow).optional();
    }

    @Override
    public void assignWardDepartment(UUID wardId, UUID departmentId, AuthenticatedStaff actor) {
        write(actor, () -> database.jdbc()
            .sql("UPDATE hospital_wards SET department_id = ? WHERE id = ? AND department_id IS DISTINCT FROM ?")
            .params(departmentId, wardId, departmentId).update());
    }

    private <T> T write(AuthenticatedStaff actor, Supplier<T> action) {
        database.bind(actor.accountId(), actor.sessionId());
        try {
            return action.get();
        } catch (DataAccessException failure) {
            throw PostgresErrors.translate(failure).<RuntimeException>map(ex -> ex).orElse(failure);
        }
    }

    private Set<UUID> matching(String sql, Set<UUID> ids) {
        return new HashSet<>(database.jdbc().sql(sql).param(array(ids)).query(UUID.class).list());
    }

    private static UUID[] array(Set<UUID> ids) {
        return ids.toArray(UUID[]::new);
    }

    private String toJson(List<PlacedElement> elements) {
        try {
            return json.writeValueAsString(elements);
        } catch (JsonProcessingException ex) {
            throw new IllegalStateException("Map layout cannot be serialized", ex);
        }
    }

    private static Building buildingRow(ResultSet row, int rowNumber) throws SQLException {
        return new Building(row.getObject("id", UUID.class), row.getString("name"), row.getInt("sort_order"), row.getInt("floor_count"),
            row.getLong("version"));
    }

    private static Floor floorRow(ResultSet row, int rowNumber) throws SQLException {
        return new Floor(row.getObject("id", UUID.class), row.getObject("building_id", UUID.class), row.getString("building"),
            row.getString("name"), row.getInt("level"), row.getInt("grid_width"), row.getInt("grid_height"), row.getInt("element_count"),
            row.getLong("version"), instant(row, "updated_at"));
    }

    private List<Point> points(String value) {
        if (value == null) {
            return null;
        }
        try {
            return json.readValue(value, POINTS);
        } catch (JsonProcessingException ex) {
            throw new IllegalStateException("Stored polygon cannot be read", ex);
        }
    }

    private Element elementRow(ResultSet row, int rowNumber) throws SQLException {
        ElementType type = ElementType.valueOf(row.getString("element_type"));
        BedState bed = type != ElementType.BED ? null : new BedState(BedStatus.valueOf(row.getString("status")),
            row.getString("status_reason"), instant(row, "status_changed_at"));
        BedCounts beds = type != ElementType.ROOM ? null : BedCounts.EMPTY.plus(BedStatus.AVAILABLE, row.getInt("available"))
            .plus(BedStatus.OCCUPIED, row.getInt("occupied")).plus(BedStatus.CLEANING, row.getInt("cleaning"))
            .plus(BedStatus.OUT_OF_SERVICE, row.getInt("out_of_service"));
        return new Element(row.getObject("id", UUID.class), type, Shape.valueOf(row.getString("shape")), row.getString("label"),
            row.getString("category"), row.getString("color"), row.getObject("ward_id", UUID.class), row.getString("ward_name"),
            row.getObject("department_id", UUID.class), row.getString("department_name"), row.getObject("room_id", UUID.class),
            row.getObject("bed_id", UUID.class), row.getInt("x"), row.getInt("y"), row.getInt("width"), row.getInt("height"),
            points(row.getString("points")), row.getInt("rotation"), bed, beds);
    }

    private static BedDetails bedRow(ResultSet row, int rowNumber) throws SQLException {
        UUID admissionId = row.getObject("admission_id", UUID.class);
        BedAdmission admission = admissionId == null ? null : new BedAdmission(admissionId, row.getObject("patient_id", UUID.class),
            row.getString("patient_name"), instant(row, "admitted_at"));
        return new BedDetails(row.getObject("id", UUID.class), row.getString("label"), row.getObject("ward_id", UUID.class),
            row.getString("ward_name"), row.getString("department"), row.getObject("room_id", UUID.class), row.getString("room_number"),
            row.getString("floor_name"), row.getString("building"), BedStatus.valueOf(row.getString("status")),
            row.getString("status_reason"), instant(row, "status_changed_at"), instant(row, "last_cleaned_at"),
            instant(row, "last_maintenance_at"), row.getLong("version"), true, admission);
    }

    private static Instant instant(ResultSet row, String column) throws SQLException {
        OffsetDateTime value = row.getObject(column, OffsetDateTime.class);
        return value == null ? null : value.toInstant();
    }
}
