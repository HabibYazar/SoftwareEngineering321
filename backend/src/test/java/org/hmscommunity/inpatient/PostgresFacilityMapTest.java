package org.hmscommunity.inpatient;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hmscommunity.testsupport.ApiTestSupport.bearer;
import static org.hmscommunity.testsupport.ApiTestSupport.json;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.hmscommunity.security.StaffRole;
import org.hmscommunity.testsupport.PostgresAppointmentSupport;
import org.hmscommunity.testsupport.RequiresPostgres;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

/** Etkileşimli hastane haritası ve yatak kapasitesi, gerçek PostgreSQL ile; her test kendi katını ve servisini oluşturur. */
@RequiresPostgres
class PostgresFacilityMapTest extends PostgresAppointmentSupport {

    private static final ObjectMapper JSON = new ObjectMapper();

    private String admin;
    private String nurse;
    private UUID wardId;
    private String wardName;
    private UUID bedId;
    private UUID floorId;

    @BeforeEach
    void prepareFloor() throws Exception {
        admin = login(StaffRole.ADMINISTRATOR);
        nurse = login(StaffRole.NURSE);
        wardName = "Harita " + UUID.randomUUID().toString().substring(0, 8);
        wardId = created(post("/api/v1/wards"), Map.of("name", wardName));
        bedId = created(post("/api/v1/wards/" + wardId + "/beds"), Map.of("label", "H-1"));
        floorId = created(post("/api/v1/facility/floors"), Map.of("building", "Test " + wardName, "name", "Zemin", "level", 0));
    }

    private ResultActions call(MockHttpServletRequestBuilder request, String token, Object body) throws Exception {
        request.header(HttpHeaders.AUTHORIZATION, bearer(token));
        if (body != null) {
            request.contentType(MediaType.APPLICATION_JSON).content(json(body));
        }
        return mvc.perform(request);
    }

    private static JsonNode body(ResultActions result) throws Exception {
        return JSON.readTree(result.andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8));
    }

    private UUID created(MockHttpServletRequestBuilder request, Object body) throws Exception {
        return UUID.fromString(body(call(request, admin, body).andExpect(status().isCreated())).get("id").asText());
    }

    private static Map<String, Object> element(String type, int x, int y, int width, int height, Object... extra) {
        Map<String, Object> element = new LinkedHashMap<>(Map.of("type", type, "x", x, "y", y, "width", width, "height", height));
        for (int index = 0; index < extra.length; index += 2) {
            element.put((String) extra[index], extra[index + 1]);
        }
        return element;
    }

    private Map<String, Object> room(UUID id, String number) {
        Map<String, Object> room = element("ROOM", 1, 1, 12, 10, "label", number, "wardId", wardId.toString());
        if (id != null) {
            room.put("id", id.toString());
        }
        return room;
    }

    private Map<String, Object> bed() {
        return element("BED", 3, 3, 3, 4, "bedId", bedId.toString());
    }

    private static Map<String, Object> changes(long version, List<Map<String, Object>> elements) {
        return Map.of("version", version, "gridWidth", 40, "gridHeight", 24, "elements", elements);
    }

    private JsonNode saveMap(long version, List<Map<String, Object>> elements) throws Exception {
        return body(call(put("/api/v1/facility/floors/" + floorId + "/map"), admin, changes(version, elements)).andExpect(status().isOk()));
    }

    private JsonNode map(String token) throws Exception {
        return body(call(get("/api/v1/facility/floors/" + floorId + "/map"), token, null).andExpect(status().isOk()));
    }

    private static JsonNode ofType(JsonNode map, String type) {
        for (JsonNode element : map.get("elements")) {
            if (type.equals(element.get("type").asText())) {
                return element;
            }
        }
        throw new AssertionError("No " + type);
    }

    @Test
    void savedMapPlacesTheBedInItsRoomAndSurvivesReloading() throws Exception {
        List<Map<String, Object>> elements = new ArrayList<>(List.of(
            element("ZONE", 0, 0, 20, 14, "category", "WARD", "wardId", wardId.toString()), room(null, "Z-01"), bed(),
            element("SPACE", 0, 14, 40, 3, "category", "CORRIDOR", "label", "Koridor"),
            element("SPACE", 25, 2, 6, 6, "category", "WAITING", "label", "Danışma", "shape", "ELLIPSE")));

        saveMap(0, elements);

        JsonNode map = map(nurse);
        assertThat(map.get("floor").get("elementCount").asInt()).isEqualTo(5);
        assertThat(map.get("floor").get("gridWidth").asInt()).isEqualTo(40);
        assertThat(map.get("floor").get("version").asLong()).isEqualTo(1);
        assertThat(ofType(map, "ZONE").get("label").asText()).isEqualTo(wardName);
        assertThat(map.get("floor").get("building").asText()).isEqualTo("Test " + wardName);
        assertThat(map.get("floor").hasNonNull("buildingId")).isTrue();
        JsonNode bed = ofType(map, "BED");
        assertThat(bed.get("label").asText()).isEqualTo("H-1");
        assertThat(bed.get("roomId")).isEqualTo(ofType(map, "ROOM").get("roomId"));
        assertThat(bed.get("bed").get("status").asText()).isEqualTo("AVAILABLE");
        assertThat(ofType(map, "ROOM").get("beds").get("available").asInt()).isEqualTo(1);

        JsonNode details = body(call(get("/api/v1/beds/" + bedId), nurse, null).andExpect(status().isOk()));
        assertThat(details.get("roomNumber").asText()).isEqualTo("Z-01");
        assertThat(details.get("floorName").asText()).isEqualTo("Zemin");
        assertThat(details.get("admissionVisible").asBoolean()).isTrue();

        // Oda ve kat kaydedilen harita için denetlenir.
        assertThat(auditEventsSinceTestStart("RECORD_CREATE")).extracting(AuditRow::entityType)
            .contains("HOSPITAL_FLOOR", "HOSPITAL_ROOM");
    }

    @Test
    void roomKeepsItsIdentityWhenTheMapIsEditedAgain() throws Exception {
        UUID roomElement = UUID.randomUUID();
        JsonNode first = saveMap(0, List.of(room(roomElement, "Z-01"), bed()));
        UUID roomId = UUID.fromString(ofType(first, "ROOM").get("roomId").asText());

        JsonNode second = saveMap(1, List.of(room(roomElement, "Z-02")));

        assertThat(ofType(second, "ROOM").get("roomId").asText()).isEqualTo(roomId.toString());
        assertThat(ofType(second, "ROOM").get("label").asText()).isEqualTo("Z-02");
        assertThat(database().admin().sql("SELECT room_id IS NULL FROM hospital_beds WHERE id = ?").param(bedId).query(Boolean.class)
            .single()).as("bed removed from the map").isTrue();

        saveMap(2, List.of());
        assertThat(database().admin().sql("SELECT count(*) FROM hospital_rooms WHERE id = ?").param(roomId).query(Long.class).single())
            .isZero();
    }

    @Test
    void staleAndInvalidMapsAreRejectedWithoutChangingAnything() throws Exception {
        saveMap(0, List.of(room(null, "Z-01"), bed()));
        String mapPath = "/api/v1/facility/floors/" + floorId + "/map";

        call(put(mapPath), admin, changes(0, List.of())).andExpect(status().isConflict())
            .andExpect(jsonPath("$.code").value("CONCURRENT_UPDATE"));
        call(put(mapPath), admin, changes(1, List.of(bed(), bed(),
                element("ROOM", 38, 0, 10, 4, "label", "Z-09", "wardId", wardId.toString())))).andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.errors[0].field").value("elements[1].bedId")).andExpect(jsonPath("$.errors[0].code").value("Unique"))
            .andExpect(jsonPath("$.errors[1].code").value("OutOfBounds"));

        UUID secondFloor = created(post("/api/v1/facility/floors"), Map.of("building", "Test " + wardName, "name", "Bir", "level", 1));
        call(put("/api/v1/facility/floors/" + secondFloor + "/map"), admin, changes(0, List.of(bed()))).andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.errors[0].code").value("Conflict"));

        assertThat(map(admin).get("elements")).hasSize(2);
        call(delete("/api/v1/facility/floors/" + floorId), admin, null).andExpect(status().isConflict());
        call(delete("/api/v1/facility/floors/" + secondFloor), admin, null).andExpect(status().isNoContent());
        call(get("/api/v1/facility/floors/" + secondFloor + "/map"), admin, null).andExpect(status().isNotFound());
    }

    @Test
    void admissionDischargeAndCleaningAppearOnTheMapAtOnce() throws Exception {
        saveMap(0, List.of(room(null, "Z-01"), bed()));

        String admission = body(call(post("/api/v1/admissions"), nurse, admission(bedId))
            .andExpect(status().isCreated())).get("id").asText();
        assertThat(ofType(map(nurse), "BED").get("bed").get("status").asText()).isEqualTo("OCCUPIED");
        JsonNode occupied = body(call(get("/api/v1/beds/" + bedId), nurse, null).andExpect(status().isOk()));
        assertThat(occupied.get("admission").get("patientId").asText()).isEqualTo(patientId.toString());

        call(post("/api/v1/admissions/" + admission + "/discharge"), nurse, Map.of("dischargeSummary", "Sentetik taburcu özeti")).andExpect(status().isOk());
        assertThat(ofType(map(nurse), "BED").get("bed").get("status").asText()).isEqualTo("CLEANING");
        String cleaner = login(StaffRole.CLEANING_STAFF);
        assertThat(ofType(map(cleaner), "BED").get("bed").get("status").asText()).isEqualTo("CLEANING");

        call(put("/api/v1/beds/" + bedId + "/status"), cleaner, Map.of("status", "AVAILABLE")).andExpect(status().isOk());
        assertThat(ofType(map(nurse), "BED").get("bed").get("status").asText()).isEqualTo("AVAILABLE");
        assertThat(ofType(map(cleaner), "BED").path("bed").has("status"))
            .as("cleaning staff only see beds that wait for cleaning").isFalse();
        call(get("/api/v1/beds/" + bedId), cleaner, null).andExpect(status().isForbidden());
        assertThat(body(call(get("/api/v1/beds/" + bedId), nurse, null)).hasNonNull("lastCleanedAt")).isTrue();
    }

    private long bedVersion(UUID bed) {
        return database().admin().sql("SELECT version FROM hospital_beds WHERE id = ?").param(bed).query(Long.class).single();
    }

    private Map<String, JsonNode> capacityByWard() throws Exception {
        Map<String, JsonNode> wards = new HashMap<>();
        body(call(get("/api/v1/bed-capacity"), nurse, null).andExpect(status().isOk())).get("wards")
            .forEach(ward -> wards.put(ward.get("id").asText(), ward));
        return wards;
    }

    private static int bedTotal(Map<String, JsonNode> capacity, UUID ward) {
        JsonNode listed = capacity.get(ward.toString());
        return listed == null ? 0 : listed.get("beds").get("total").asInt();
    }

    /** Regression: a bed moved to another ward must leave no ghost on the old floor map and keep every count consistent. */
    @Test
    void relocatedBedLeavesNoGhostOnTheOldFloorMapAndCountsStayConsistent() throws Exception {
        UUID otherWard = created(post("/api/v1/wards"), Map.of("name", "Hedef " + UUID.randomUUID().toString().substring(0, 8)));
        saveMap(0, List.of(element("ZONE", 0, 0, 20, 14, "category", "WARD", "wardId", wardId.toString()), room(null, "Z-01"), bed()));
        JsonNode before = map(admin);
        assertThat(before.get("floor").get("elementCount").asInt()).isEqualTo(3);
        long floorVersion = before.get("floor").get("version").asLong();

        call(put("/api/v1/beds/" + bedId), admin, Map.of("wardId", otherWard.toString(), "label", "H-1", "version", bedVersion(bedId)))
            .andExpect(status().isOk()).andExpect(jsonPath("$.wardId").value(otherWard.toString()));

        JsonNode after = map(nurse);
        assertThat(after.get("elements")).extracting(element -> element.get("type").asText()).containsExactlyInAnyOrder("ZONE", "ROOM");
        assertThat(after.get("floor").get("elementCount").asInt()).as("floor summary").isEqualTo(after.get("elements").size()).isEqualTo(2);
        assertThat(after.get("floor").get("version").asLong()).as("old map editors must reload").isEqualTo(floorVersion + 1);
        assertThat(ofType(after, "ROOM").get("beds").get("available").asInt()).isZero();
        assertThat(database().admin().sql("SELECT count(*) FROM facility_map_elements WHERE bed_id = ?").param(bedId)
            .query(Long.class).single()).isZero();
        assertThat(database().admin().sql("SELECT room_id IS NULL FROM hospital_beds WHERE id = ?").param(bedId)
            .query(Boolean.class).single()).isTrue();
        JsonNode details = body(call(get("/api/v1/beds/" + bedId), nurse, null).andExpect(status().isOk()));
        assertThat(details.get("wardId").asText()).isEqualTo(otherWard.toString());
        assertThat(details.hasNonNull("roomNumber")).isFalse();

        Map<String, JsonNode> capacity = capacityByWard();
        assertThat(bedTotal(capacity, wardId)).isZero();
        assertThat(bedTotal(capacity, otherWard)).isEqualTo(1);

        // An editor still holding the old map cannot put the ghost back.
        call(put("/api/v1/facility/floors/" + floorId + "/map"), admin, changes(floorVersion, List.of(room(null, "Z-01"), bed())))
            .andExpect(status().isConflict());
        assertThat(map(admin).get("elements")).hasSize(2);
    }

    @Test
    void renamingABedInItsOwnWardKeepsItOnTheMap() throws Exception {
        saveMap(0, List.of(room(null, "Z-01"), bed()));
        long floorVersion = map(admin).get("floor").get("version").asLong();

        call(put("/api/v1/beds/" + bedId), admin, Map.of("wardId", wardId.toString(), "label", "H-1A", "version", bedVersion(bedId)))
            .andExpect(status().isOk());

        JsonNode map = map(admin);
        assertThat(ofType(map, "BED").get("label").asText()).isEqualTo("H-1A");
        assertThat(map.get("floor").get("elementCount").asInt()).isEqualTo(2);
        assertThat(map.get("floor").get("version").asLong()).isEqualTo(floorVersion);
    }

    @Test
    void staleBedRelocationChangesNothing() throws Exception {
        UUID otherWard = created(post("/api/v1/wards"), Map.of("name", "Hedef " + UUID.randomUUID().toString().substring(0, 8)));
        saveMap(0, List.of(room(null, "Z-01"), bed()));
        long stale = bedVersion(bedId);
        call(put("/api/v1/beds/" + bedId), admin, Map.of("wardId", wardId.toString(), "label", "H-1B", "version", stale))
            .andExpect(status().isOk());

        call(put("/api/v1/beds/" + bedId), admin, Map.of("wardId", otherWard.toString(), "label", "H-1B", "version", stale))
            .andExpect(status().isConflict());

        JsonNode map = map(admin);
        assertThat(ofType(map, "BED").get("bedId").asText()).isEqualTo(bedId.toString());
        assertThat(map.get("floor").get("elementCount").asInt()).isEqualTo(2);
    }

    @Test
    void deletedBedIsRemovedFromTheFloorSummary() throws Exception {
        saveMap(0, List.of(room(null, "Z-01"), bed()));
        long floorVersion = map(admin).get("floor").get("version").asLong();

        call(delete("/api/v1/beds/" + bedId), admin, null).andExpect(status().isNoContent());

        JsonNode map = map(admin);
        assertThat(map.get("elements")).hasSize(1);
        assertThat(map.get("floor").get("elementCount").asInt()).isEqualTo(1);
        assertThat(map.get("floor").get("version").asLong()).isEqualTo(floorVersion + 1);
    }

    @Test
    void bedCapacityAndWardOccupancyShowTheSameNumbers() throws Exception {
        UUID department = database().admin().sql("SELECT id FROM departments ORDER BY name LIMIT 1").query(UUID.class).single();
        String departmentPath = "/api/v1/wards/" + wardId + "/department";
        call(put(departmentPath), admin, Map.of("departmentId", department.toString())).andExpect(status().isNoContent());
        call(put(departmentPath), admin, Map.of("departmentId", UUID.randomUUID().toString())).andExpect(status().is4xxClientError());
        UUID second = created(post("/api/v1/wards/" + wardId + "/beds"), Map.of("label", "H-2"));
        call(post("/api/v1/admissions"), nurse, admission(second))
            .andExpect(status().isCreated());

        JsonNode capacity = body(call(get("/api/v1/bed-capacity"), nurse, null).andExpect(status().isOk()));

        Map<String, JsonNode> wards = new HashMap<>();
        capacity.get("wards").forEach(ward -> wards.put(ward.get("id").asText(), ward));
        JsonNode ward = wards.get(wardId.toString());
        assertThat(ward.get("departmentId").asText()).isEqualTo(department.toString());
        assertThat(ward.get("beds").get("total").asInt()).isEqualTo(2);
        assertThat(ward.get("beds").get("occupied").asInt()).isEqualTo(1);
        assertThat(ward.get("beds").get("occupancyRate").asDouble()).isEqualTo(50.0);
        int total = 0;
        for (JsonNode listed : body(call(get("/api/v1/wards"), nurse, null).andExpect(status().isOk()))) {
            total += listed.get("beds").size();
        }
        assertThat(capacity.get("totals").get("total").asInt()).isEqualTo(total);
        assertThat(capacity.get("trend")).hasSize(30);
        JsonNode today = capacity.get("trend").get(29);
        assertThat(today.get("occupied").asInt()).isEqualTo(capacity.get("totals").get("occupied").asInt());
        call(get("/api/v1/bed-capacity").param("from", "2026-02-01").param("to", "2026-01-01"), nurse, null)
            .andExpect(status().isBadRequest());
    }

    private UUID buildingOf(UUID floor) throws Exception {
        for (JsonNode listed : body(call(get("/api/v1/facility/floors"), admin, null).andExpect(status().isOk()))) {
            if (listed.get("id").asText().equals(floor.toString())) {
                return UUID.fromString(listed.get("buildingId").asText());
            }
        }
        throw new AssertionError("Floor not listed");
    }

    @Test
    void buildingsAreManagedRenamedAndOrdered() throws Exception {
        String name = "Blok " + wardName;
        JsonNode created = body(call(post("/api/v1/facility/buildings"), admin, Map.of("name", name)).andExpect(status().isCreated()));
        UUID building = UUID.fromString(created.get("id").asText());
        call(post("/api/v1/facility/buildings"), admin, Map.of("name", name.toUpperCase(java.util.Locale.ROOT)))
            .andExpect(status().isBadRequest()).andExpect(jsonPath("$.errors[0].code").value("Unique"));

        UUID floor = created(post("/api/v1/facility/floors"), Map.of("buildingId", building.toString(), "name", "Bodrum", "level", -1));
        call(post("/api/v1/facility/floors"), admin, Map.of("buildingId", building.toString(), "name", "Tekrar", "level", -1))
            .andExpect(status().isBadRequest()).andExpect(jsonPath("$.errors[0].field").value("level"));

        JsonNode renamed = body(call(put("/api/v1/facility/buildings/" + building), admin, Map.of("name", name + " Yeni", "version", 0))
            .andExpect(status().isOk()));
        assertThat(renamed.get("floorCount").asInt()).isEqualTo(1);
        call(put("/api/v1/facility/buildings/" + building), admin, Map.of("name", "Eski", "version", 0)).andExpect(status().isConflict())
            .andExpect(jsonPath("$.code").value("CONCURRENT_UPDATE"));
        JsonNode floorMap = body(call(get("/api/v1/facility/floors/" + floor + "/map"), admin, null).andExpect(status().isOk()));
        assertThat(floorMap.get("floor").get("building").asText()).as("floors follow the building name").isEqualTo(name + " Yeni");

        List<String> order = new ArrayList<>();
        body(call(get("/api/v1/facility/buildings"), nurse, null).andExpect(status().isOk())).forEach(b -> order.add(b.get("id").asText()));
        order.remove(building.toString());
        order.add(0, building.toString());
        JsonNode reordered = body(call(put("/api/v1/facility/buildings/order"), admin, Map.of("buildingIds", order)).andExpect(status().isOk()));
        assertThat(reordered.get(0).get("id").asText()).isEqualTo(building.toString());
        assertThat(body(call(get("/api/v1/facility/floors"), nurse, null)).get(0).get("buildingId").asText()).isEqualTo(building.toString());
        call(put("/api/v1/facility/buildings/order"), admin, Map.of("buildingIds", List.of(building.toString())))
            .andExpect(status().isBadRequest());

        call(delete("/api/v1/facility/buildings/" + building), admin, null).andExpect(status().isConflict())
            .andExpect(jsonPath("$.code").value("BUILDING_NOT_EMPTY"));
        call(delete("/api/v1/facility/floors/" + floor), admin, null).andExpect(status().isNoContent());
        call(delete("/api/v1/facility/buildings/" + building), admin, null).andExpect(status().isNoContent());
        assertThat(auditEventsSinceTestStart("RECORD_CREATE")).extracting(AuditRow::entityType).contains("HOSPITAL_BUILDING");
    }

    @Test
    void polygonRoomsZonesAndBedRotationArePersisted() throws Exception {
        List<Map<String, Object>> lShape = List.of(point(0, 0), point(14, 0), point(14, 6), point(6, 6), point(6, 16), point(0, 16));
        Map<String, Object> room = new LinkedHashMap<>(Map.of("id", UUID.randomUUID().toString(), "type", "ROOM", "shape", "POLYGON",
            "label", "L-1", "wardId", wardId.toString(), "points", lShape));
        Map<String, Object> zone = new LinkedHashMap<>(Map.of("type", "ZONE", "shape", "POLYGON", "category", "RESTRICTED",
            "label", "Steril alan", "color", "#AA3355", "points", List.of(point(0, 0), point(30, 0), point(30, 20), point(0, 20))));
        Map<String, Object> bed = element("BED", 1, 9, 3, 4, "bedId", bedId.toString(), "rotation", 90);

        JsonNode saved = saveMap(0, List.of(zone, room, bed));

        JsonNode storedRoom = ofType(saved, "ROOM");
        assertThat(storedRoom.get("shape").asText()).isEqualTo("POLYGON");
        assertThat(storedRoom.get("points")).hasSize(6);
        assertThat(storedRoom.get("width").asInt()).isEqualTo(14);
        assertThat(storedRoom.get("height").asInt()).isEqualTo(16);
        JsonNode storedZone = ofType(saved, "ZONE");
        assertThat(storedZone.get("category").asText()).isEqualTo("RESTRICTED");
        assertThat(storedZone.get("color").asText()).isEqualTo("#aa3355");
        assertThat(ofType(saved, "BED").get("rotation").asInt()).isEqualTo(90);
        assertThat(ofType(saved, "BED").get("roomId").asText()).isEqualTo(storedRoom.get("roomId").asText());

        // Bölge kaldırılınca oda ve yatak yerinde kalır.
        JsonNode withoutZone = saveMap(1, List.of(room, bed));
        assertThat(withoutZone.get("elements")).hasSize(2);
        assertThat(ofType(withoutZone, "ROOM").get("roomId").asText()).isEqualTo(storedRoom.get("roomId").asText());

        // Oda oyuğuna taşınan yatak reddedilir; geçersiz çokgen de.
        String mapPath = "/api/v1/facility/floors/" + floorId + "/map";
        call(put(mapPath), admin, changes(2, List.of(room, element("BED", 8, 9, 3, 4, "bedId", bedId.toString()))))
            .andExpect(status().isBadRequest()).andExpect(jsonPath("$.errors[0].code").value("NotInRoom"));
        Map<String, Object> bowTie = new LinkedHashMap<>(room);
        bowTie.put("points", List.of(point(0, 0), point(10, 10), point(10, 0), point(0, 6)));
        call(put(mapPath), admin, changes(2, List.of(bowTie))).andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.errors[0].code").value("SelfIntersecting"));
    }

    @Test
    void removingABedFromTheMapKeepsTheBedRecordAndItsAdmission() throws Exception {
        saveMap(0, List.of(room(null, "Z-01"), bed()));
        call(post("/api/v1/admissions"), nurse, admission(bedId))
            .andExpect(status().isCreated());

        saveMap(1, List.of(room(null, "Z-01")));

        JsonNode details = body(call(get("/api/v1/beds/" + bedId), nurse, null).andExpect(status().isOk()));
        assertThat(details.get("status").asText()).as("status still comes from the admission").isEqualTo("OCCUPIED");
        assertThat(details.get("admission").get("patientId").asText()).isEqualTo(patientId.toString());
        assertThat(details.has("roomNumber")).isFalse();
    }

    @Test
    void duplicatedFloorCopiesTheLayoutButNeverTheBeds() throws Exception {
        saveMap(0, List.of(element("ZONE", 0, 0, 20, 14, "category", "WARD", "wardId", wardId.toString()), room(null, "Z-01"), bed(),
            element("SPACE", 0, 14, 40, 3, "category", "CORRIDOR", "label", "Koridor")));

        JsonNode copy = body(call(post("/api/v1/facility/floors/" + floorId + "/duplicate"), admin, Map.of("name", "Kopya", "level", 3))
            .andExpect(status().isCreated()));

        assertThat(copy.get("floor").get("buildingId").asText()).isEqualTo(buildingOf(floorId).toString());
        assertThat(copy.get("floor").get("gridWidth").asInt()).isEqualTo(40);
        List<String> types = new ArrayList<>();
        copy.get("elements").forEach(element -> types.add(element.get("type").asText()));
        assertThat(types).containsExactlyInAnyOrder("ZONE", "ROOM", "SPACE");
        assertThat(ofType(copy, "ROOM").get("roomId").asText()).isNotEqualTo(ofType(map(admin), "ROOM").get("roomId").asText());
        assertThat(ofType(map(admin), "BED").get("bedId").asText()).as("the bed stays on the source floor").isEqualTo(bedId.toString());
        call(post("/api/v1/facility/floors/" + floorId + "/duplicate"), admin, Map.of("name", "Kopya", "level", 3))
            .andExpect(status().isBadRequest()).andExpect(jsonPath("$.errors[0].field").value("level"));
        call(post("/api/v1/facility/floors/" + floorId + "/duplicate"), nurse, Map.of("name", "Kopya", "level", 4))
            .andExpect(status().isForbidden());
    }

    @Test
    void aBedCannotBeMappedTwiceEvenByConcurrentEditors() throws Exception {
        saveMap(0, List.of(room(null, "Z-01"), bed()));
        UUID secondFloor = created(post("/api/v1/facility/floors"), Map.of("building", "Test " + wardName, "name", "Bir", "level", 1));
        call(put("/api/v1/facility/floors/" + secondFloor + "/map"), admin,
            changes(0, List.of(element("ROOM", 1, 1, 12, 10, "label", "B-01", "wardId", wardId.toString()), bed())))
            .andExpect(status().isBadRequest()).andExpect(jsonPath("$.errors[0].field").value("elements[1].bedId"))
            .andExpect(jsonPath("$.errors[0].code").value("Conflict"));
        // Veritabanı kısıtı da aynı yatağın ikinci konumunu reddeder.
        org.assertj.core.api.Assertions.assertThatThrownBy(() -> database().asAdministrator("""
                INSERT INTO facility_map_elements (floor_id, element_type, ward_id, bed_id, x, y, width, height)
                VALUES (?, 'BED', ?, ?, 1, 1, 3, 3)""", secondFloor, wardId, bedId)).hasMessageContaining("uq_map_elements_bed");
    }

    private static Map<String, Object> point(double x, double y) {
        return Map.of("x", x, "y", y);
    }

    @Test
    void onlyWardManagersEditTheMap() throws Exception {
        for (String token : List.of(nurse, receptionistToken, login(StaffRole.CLEANING_STAFF))) {
            call(put("/api/v1/facility/floors/" + floorId + "/map"), token, changes(0, List.of())).andExpect(status().isForbidden());
            call(post("/api/v1/facility/floors"), token, Map.of("building", "X", "name", "Y", "level", 0)).andExpect(status().isForbidden());
            call(post("/api/v1/facility/buildings"), token, Map.of("name", "X")).andExpect(status().isForbidden());
            call(put("/api/v1/facility/buildings/order"), token, Map.of("buildingIds", List.of())).andExpect(status().isForbidden());
            call(post("/api/v1/facility/floors/" + floorId + "/duplicate"), token, Map.of("name", "Y", "level", 9))
                .andExpect(status().isForbidden());
        }
        call(get("/api/v1/facility/buildings"), nurse, null).andExpect(status().isOk());
        call(get("/api/v1/facility/floors"), login(StaffRole.LAB_TECHNICIAN), null).andExpect(status().isForbidden());
        call(post("/api/v1/facility/floors"), admin, Map.of("building", " ", "name", "Y", "level", 0)).andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.errors[0].field").value("building"));
    }

    /** #361 (FR-23.10): yeni yatışta neden ve sorumlu hekim zorunludur. */
    private Map<String, String> admission(UUID bed) {
        return Map.of("patientId", patientId.toString(), "bedId", bed.toString(), "reason", "Sentetik yatış nedeni",
            "responsiblePhysicianId", physician.staffMemberId().toString());
    }
}
