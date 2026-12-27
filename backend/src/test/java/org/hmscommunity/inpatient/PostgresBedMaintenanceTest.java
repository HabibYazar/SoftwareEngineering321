package org.hmscommunity.inpatient;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hmscommunity.testsupport.ApiTestSupport.bearer;
import static org.hmscommunity.testsupport.ApiTestSupport.json;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.util.HashMap;
import java.util.Map;
import java.util.UUID;
import org.hmscommunity.security.StaffRole;
import org.hmscommunity.testsupport.PostgresIntegrationTest;
import org.hmscommunity.testsupport.RequiresPostgres;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

/** US-24 (#361): maintenance plan of an out-of-service bed against real PostgreSQL (V30). */
@RequiresPostgres
class PostgresBedMaintenanceTest extends PostgresIntegrationTest {

    private static final ObjectMapper JSON = new ObjectMapper();
    private static final java.time.ZoneId ZONE = java.time.ZoneId.of("Europe/Istanbul");

    private String admin;
    private String nurse;
    private UUID bedId;
    private UUID nurseStaffId;

    @BeforeEach
    void outOfServiceBed() throws Exception {
        admin = login(StaffRole.ADMINISTRATOR);
        nurse = login(StaffRole.NURSE);
        UUID wardId = id(call(post("/api/v1/wards"), admin, Map.of("name", "Bakım " + UUID.randomUUID().toString().substring(0, 8))));
        bedId = id(call(post("/api/v1/wards/" + wardId + "/beds"), admin, Map.of("label", "B-1")));
        nurseStaffId = staffOf(database().accountId(StaffRole.NURSE));
    }

    private static UUID staffOf(UUID accountId) {
        return database().admin().sql("SELECT staff_member_id FROM user_accounts WHERE id = ?").param(accountId)
            .query(UUID.class).single();
    }

    private ResultActions call(MockHttpServletRequestBuilder request, String token, Object body) throws Exception {
        request.header(HttpHeaders.AUTHORIZATION, bearer(token));
        if (body != null) {
            request.contentType(MediaType.APPLICATION_JSON).content(json(body));
        }
        return mvc.perform(request);
    }

    private static UUID id(ResultActions result) throws Exception {
        return UUID.fromString(read(result.andExpect(status().isCreated())).get("id").asText());
    }

    private static JsonNode read(ResultActions result) throws Exception {
        return JSON.readTree(result.andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8));
    }

    private ResultActions setStatus(String status, String reason, UUID responsible, LocalDate dueOn) throws Exception {
        Map<String, Object> change = new HashMap<>();
        change.put("status", status);
        change.put("statusReason", reason);
        change.put("maintenanceResponsibleId", responsible == null ? null : responsible.toString());
        change.put("maintenanceDueOn", dueOn == null ? null : dueOn.toString());
        return call(put("/api/v1/beds/" + bedId + "/status"), nurse, change);
    }

    private JsonNode worklistEntry() throws Exception {
        for (JsonNode item : read(call(get("/api/v1/beds/maintenance"), nurse, null).andExpect(status().isOk()))) {
            if (item.get("bedId").asText().equals(bedId.toString())) {
                return item;
            }
        }
        return null;
    }

    private Map<String, Object> plan() {
        return database().admin().sql("SELECT maintenance_responsible_id, maintenance_due_on FROM hospital_beds WHERE id = ?")
            .param(bedId).query().singleRow();
    }

    @Test
    void aNursePlansTheRepairAndFindsItInTheWorklistUntilTheBedIsAvailable() throws Exception {
        LocalDate dueOn = LocalDate.now(ZONE).plusDays(2);
        setStatus("OUT_OF_SERVICE", "Yatak motoru arızalı", nurseStaffId, dueOn).andExpect(status().isOk())
            .andExpect(jsonPath("$.maintenanceResponsibleId").value(nurseStaffId.toString()))
            .andExpect(jsonPath("$.maintenanceDueOn").value(dueOn.toString()));

        JsonNode entry = worklistEntry();
        assertThat(entry).isNotNull();
        assertThat(entry.get("responsibleRole").asText()).isEqualTo("Nurse");
        assertThat(entry.get("responsibleName").asText()).isNotBlank();
        assertThat(entry.get("dueOn").asText()).isEqualTo(dueOn.toString());
        assertThat(entry.get("overdue").asBoolean()).isFalse();
        assertThat(entry.get("statusReason").asText()).isEqualTo("Yatak motoru arızalı");

        // Finishing the work: the bed becomes available and the plan is removed with it (V30).
        setStatus("AVAILABLE", null, null, null).andExpect(status().isOk());
        assertThat(worklistEntry()).isNull();
        assertThat(plan().values()).containsOnlyNulls();
    }

    @Test
    void anOverdueDateStaysAndIsMarkedWhileANewPastDateIsRejected() throws Exception {
        setStatus("OUT_OF_SERVICE", "Arıza", null, null).andExpect(status().isOk());
        assertThat(worklistEntry().get("overdue").asBoolean()).isFalse();

        setStatus("OUT_OF_SERVICE", "Arıza", null, LocalDate.now(ZONE).minusDays(1)).andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.errors[0].field").value("maintenanceDueOn"));

        LocalDate overdue = LocalDate.now(ZONE).minusDays(3);
        database().admin().sql("DO $$ BEGIN PERFORM set_config('session_replication_role', 'replica', true); "
            + "UPDATE hospital_beds SET maintenance_due_on = '" + overdue + "' WHERE id = '" + bedId + "'; END $$").update();
        assertThat(worklistEntry().get("overdue").asBoolean()).isTrue();
        // Changing the reason keeps the unchanged overdue date.
        setStatus("OUT_OF_SERVICE", "Parça bekleniyor", null, overdue).andExpect(status().isOk());
        assertThat(worklistEntry().get("dueOn").asText()).isEqualTo(overdue.toString());
    }

    @Test
    void onlyActiveStaffCanBeResponsibleAndOnlyForAnOutOfServiceBed() throws Exception {
        UUID deactivated = staffOf(database().deactivatedAccountId());
        setStatus("OUT_OF_SERVICE", "Arıza", deactivated, null).andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.errors[0].field").value("maintenanceResponsibleId"));
        setStatus("CLEANING", null, nurseStaffId, null).andExpect(status().isBadRequest());
        assertThat(plan().values()).containsOnlyNulls();

        JsonNode staff = read(call(get("/api/v1/beds/maintenance/staff"), nurse, null).andExpect(status().isOk()));
        assertThat(staff.findValuesAsText("id")).contains(nurseStaffId.toString()).doesNotContain(deactivated.toString());
        assertThat(staff.get(0).has("role") && staff.get(0).has("displayName")).isTrue();
    }

    @Test
    void theWorklistAndTheStaffListNeedBedStatusManagement() throws Exception {
        for (StaffRole role : new StaffRole[] {StaffRole.RECEPTIONIST, StaffRole.CLEANING_STAFF, StaffRole.LAB_TECHNICIAN}) {
            String token = login(role);
            call(get("/api/v1/beds/maintenance"), token, null).andExpect(status().isForbidden());
            call(get("/api/v1/beds/maintenance/staff"), token, null).andExpect(status().isForbidden());
        }
        call(get("/api/v1/beds/maintenance"), admin, null).andExpect(status().isOk());
    }
}
