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
import java.util.HashMap;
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

/**
 * #361 (US-23, FR-23.7 – FR-23.11, V31): yatış nedeni, sorumlu hekim ve taburcu özeti, gerçek PostgreSQL ve gerçek
 * oturumlarla. Neden ve özet klinik metindir: yalnızca ADMISSION_MANAGE yetkisiyle döner, Resepsiyonist görmez.
 */
@RequiresPostgres
class PostgresAdmissionDetailsTest extends PostgresAppointmentSupport {

    private static final ObjectMapper JSON = new ObjectMapper();
    private static final String REASON = "Sentetik yatış nedeni 361";
    private static final String SUMMARY = "Sentetik taburcu özeti 361";

    private String admin;
    private String nurse;

    @BeforeEach
    void signIn() throws Exception {
        admin = login(StaffRole.ADMINISTRATOR);
        nurse = login(StaffRole.NURSE);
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

    private UUID freeBed() throws Exception {
        UUID ward = UUID.fromString(body(call(post("/api/v1/wards"), admin,
            Map.of("name", "Sentetik Yatış " + UUID.randomUUID().toString().substring(0, 8))).andExpect(status().isCreated())).get("id").asText());
        return UUID.fromString(body(call(post("/api/v1/wards/" + ward + "/beds"), admin, Map.of("label", "D-1"))
            .andExpect(status().isCreated())).get("id").asText());
    }

    private Map<String, Object> admission(UUID bed, String reason, UUID physicianId) {
        Map<String, Object> input = new HashMap<>();
        input.put("patientId", patientId.toString());
        input.put("bedId", bed.toString());
        input.put("reason", reason);
        input.put("responsiblePhysicianId", physicianId == null ? null : physicianId.toString());
        return input;
    }

    private UUID staffMemberOf(StaffRole role) {
        return database().admin().sql("SELECT staff_member_id FROM user_accounts WHERE id = ?")
            .param(database().accountId(role)).query(UUID.class).single();
    }

    private JsonNode listed(String token, String admissionId) throws Exception {
        for (JsonNode row : body(call(get("/api/v1/admissions"), token, null).andExpect(status().isOk()))) {
            if (row.get("id").asText().equals(admissionId)) {
                return row;
            }
        }
        throw new AssertionError("admission not listed");
    }

    @Test
    void reasonAndPhysicianAreSavedAndTheReceptionistSeesOnlyThePhysician() throws Exception {
        markAuditStart();
        JsonNode created = body(call(post("/api/v1/admissions"), nurse, admission(freeBed(), "  " + REASON + "  ", physician.staffMemberId()))
            .andExpect(status().isCreated()));
        String id = created.get("id").asText();
        assertThat(created.get("reason").asText()).isEqualTo(REASON);
        assertThat(created.get("responsiblePhysicianId").asText()).isEqualTo(physician.staffMemberId().toString());
        assertThat(created.get("responsiblePhysicianName").asText()).isNotBlank();
        assertThat(created.has("dischargeSummary")).isFalse();

        assertThat(listed(nurse, id).get("reason").asText()).isEqualTo(REASON);
        JsonNode reception = listed(receptionistToken, id);
        assertThat(reception.has("reason")).isFalse();
        assertThat(reception.get("responsiblePhysicianName").asText()).isEqualTo(created.get("responsiblePhysicianName").asText());

        // Denetim kaydı metni değil, yalnızca alan adlarını tutar (V31).
        assertThat(auditEventsSinceTestStart("RECORD_CREATE")).filteredOn(event -> "ADMISSION".equals(event.entityType()))
            .singleElement().satisfies(event -> assertThat(event.details().toString()).doesNotContain(REASON));
    }

    @Test
    void reasonAndAnActivePhysicianAreRequired() throws Exception {
        UUID bed = freeBed();
        call(post("/api/v1/admissions"), nurse, admission(bed, " ", null)).andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.errors[*].field").value(org.hamcrest.Matchers.containsInAnyOrder("reason", "responsiblePhysicianId")));
        call(post("/api/v1/admissions"), nurse, admission(bed, "x".repeat(1001), physician.staffMemberId()))
            .andExpect(status().isBadRequest()).andExpect(jsonPath("$.errors[0].field").value("reason"));
        // Hemşire hekim değildir; bilinmeyen kimlik de seçilemez.
        call(post("/api/v1/admissions"), nurse, admission(bed, REASON, staffMemberOf(StaffRole.NURSE)))
            .andExpect(status().isBadRequest()).andExpect(jsonPath("$.errors[0].field").value("responsiblePhysicianId"))
            .andExpect(jsonPath("$.errors[0].code").value("NotAllowed"));
        call(post("/api/v1/admissions"), nurse, admission(bed, REASON, UUID.randomUUID()))
            .andExpect(status().isBadRequest()).andExpect(jsonPath("$.errors[0].field").value("responsiblePhysicianId"));
        assertThat(database().admin().sql("SELECT status FROM hospital_beds WHERE id = ?").param(bed).query(String.class).single())
            .isEqualTo("AVAILABLE");
    }

    @Test
    void detailsChangeDuringTheStayAndTheSummaryComesWithTheDischarge() throws Exception {
        String id = body(call(post("/api/v1/admissions"), nurse, admission(freeBed(), REASON, physician.staffMemberId()))
            .andExpect(status().isCreated())).get("id").asText();

        call(put("/api/v1/admissions/" + id), nurse, Map.of("reason", "Düzeltilmiş neden", "responsiblePhysicianId",
            otherPhysician.staffMemberId().toString())).andExpect(status().isOk())
            .andExpect(jsonPath("$.reason").value("Düzeltilmiş neden"))
            .andExpect(jsonPath("$.responsiblePhysicianId").value(otherPhysician.staffMemberId().toString()));
        call(put("/api/v1/admissions/" + id), nurse, Map.of("reason", " ", "responsiblePhysicianId",
            staffMemberOf(StaffRole.NURSE).toString())).andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.errors.length()").value(2));
        call(put("/api/v1/admissions/" + id), receptionistToken, Map.of("reason", "x", "responsiblePhysicianId",
            physician.staffMemberId().toString())).andExpect(status().isForbidden());

        call(post("/api/v1/admissions/" + id + "/discharge"), nurse, null).andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.errors[0].field").value("dischargeSummary"));
        call(post("/api/v1/admissions/" + id + "/discharge"), nurse, Map.of("dischargeSummary", " ")).andExpect(status().isBadRequest());
        call(post("/api/v1/admissions/" + id + "/discharge"), nurse, Map.of("dischargeSummary", SUMMARY)).andExpect(status().isOk())
            .andExpect(jsonPath("$.dischargeSummary").value(SUMMARY)).andExpect(jsonPath("$.dischargedAt").isNotEmpty());
        assertThat(database().admin().sql("SELECT discharge_summary FROM admissions WHERE id = ?::uuid").param(id)
            .query(String.class).single()).isEqualTo(SUMMARY);

        // Taburcudan sonra hiçbir ayrıntı değişmez.
        call(put("/api/v1/admissions/" + id), nurse, Map.of("reason", "Geç düzeltme", "responsiblePhysicianId",
            physician.staffMemberId().toString())).andExpect(status().isConflict())
            .andExpect(jsonPath("$.code").value("ADMISSION_STATE_CONFLICT"));
        call(put("/api/v1/admissions/" + UUID.randomUUID()), nurse, Map.of("reason", "x", "responsiblePhysicianId",
            physician.staffMemberId().toString())).andExpect(status().isNotFound());
    }

    @Test
    void thePhysicianChoicesAreActivePhysiciansForAdmissionManagersOnly() throws Exception {
        JsonNode choices = body(call(get("/api/v1/admissions/physicians"), nurse, null).andExpect(status().isOk()));
        assertThat(choices.findValuesAsText("id")).contains(physician.staffMemberId().toString(), otherPhysician.staffMemberId().toString())
            .doesNotContain(staffMemberOf(StaffRole.NURSE).toString());
        assertThat(choices.findValuesAsText("displayName")).allSatisfy(name -> assertThat(name).isNotBlank());
        call(get("/api/v1/admissions/physicians"), receptionistToken, null).andExpect(status().isForbidden());
        call(get("/api/v1/admissions/physicians"), login(StaffRole.CLEANING_STAFF), null).andExpect(status().isForbidden());
    }
}
