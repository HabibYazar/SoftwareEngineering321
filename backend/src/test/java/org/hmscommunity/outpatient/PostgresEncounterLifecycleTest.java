package org.hmscommunity.outpatient;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hmscommunity.testsupport.ApiTestSupport.bearer;
import static org.hmscommunity.testsupport.ApiTestSupport.json;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.util.Map;
import java.util.UUID;
import org.hmscommunity.security.StaffRole;
import org.hmscommunity.testsupport.PostgresAppointmentSupport;
import org.hmscommunity.testsupport.RequiresPostgres;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MvcResult;

/** US-15 (#108): muayene başlatma ve tamamlama, gerçek PostgreSQL ve V13 kısıt tetikleyicisiyle. */
@RequiresPostgres
class PostgresEncounterLifecycleTest extends PostgresAppointmentSupport {

    private static final ObjectMapper JSON = new ObjectMapper();
    private String physicianToken;
    private String otherPhysicianToken;
    private String adminToken;

    @BeforeEach
    void logInActors() throws Exception {
        physicianToken = login(physician);
        otherPhysicianToken = login(otherPhysician);
        adminToken = login(StaffRole.ADMINISTRATOR);
    }

    @Test
    void startAndCompleteLifecycleTransitionsAppointmentAndEncounterTogether() throws Exception {
        UUID appointmentId = bookViaApi(slot(10, 0));

        MvcResult startedResult = mvc.perform(post("/api/v1/encounters")
                .header(HttpHeaders.AUTHORIZATION, bearer(physicianToken))
                .contentType(MediaType.APPLICATION_JSON)
                .content(json(Map.of("appointmentId", appointmentId.toString()))))
            .andExpect(status().isCreated())
            .andExpect(jsonPath("$.appointmentId").value(appointmentId.toString()))
            .andExpect(jsonPath("$.patientId").value(patientId.toString()))
            .andExpect(jsonPath("$.physicianId").value(physician.staffMemberId().toString()))
            .andExpect(jsonPath("$.status").value("IN_EXAMINATION"))
            .andReturn();
        UUID encounterId = UUID.fromString(JSON.readTree(startedResult.getResponse().getContentAsString()).get("id").asText());

        String appointmentStatus = database().admin()
            .sql("SELECT status FROM appointments WHERE id = ?")
            .param(appointmentId).query(String.class).single();
        assertThat(appointmentStatus).isEqualTo("IN_EXAMINATION");

        mvc.perform(put("/api/v1/encounters/" + encounterId + "/clinical-note")
                .header(HttpHeaders.AUTHORIZATION, bearer(physicianToken))
                .contentType(MediaType.APPLICATION_JSON)
                .content(json(Map.of("complaint", "Baş ağrısı", "findings", "Normal", "diagnosis", "Migren"))))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.editable").value(true));

        mvc.perform(patch("/api/v1/encounters/" + encounterId)
                .header(HttpHeaders.AUTHORIZATION, bearer(physicianToken))
                .contentType(MediaType.APPLICATION_JSON)
                .content(json(Map.of("status", "COMPLETED"))))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.id").value(encounterId.toString()))
            .andExpect(jsonPath("$.status").value("COMPLETED"))
            .andExpect(jsonPath("$.completedAt").isNotEmpty());

        String completedAppointmentStatus = database().admin()
            .sql("SELECT status FROM appointments WHERE id = ?")
            .param(appointmentId).query(String.class).single();
        assertThat(completedAppointmentStatus).isEqualTo("COMPLETED");

        mvc.perform(put("/api/v1/encounters/" + encounterId + "/clinical-note")
                .header(HttpHeaders.AUTHORIZATION, bearer(physicianToken))
                .contentType(MediaType.APPLICATION_JSON)
                .content(json(Map.of("complaint", "Değişiklik", "findings", "Normal", "diagnosis", "Migren"))))
            .andExpect(status().isConflict())
            .andExpect(jsonPath("$.code").value("RECORD_LOCKED"));
    }

    @Test
    void onlyAssignedPhysicianMayStartAndComplete() throws Exception {
        UUID appointmentId = bookViaApi(slot(10, 15));

        for (String token : new String[] {otherPhysicianToken, adminToken}) {
            mvc.perform(post("/api/v1/encounters")
                    .header(HttpHeaders.AUTHORIZATION, bearer(token))
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(json(Map.of("appointmentId", appointmentId.toString()))))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("ACCESS_DENIED"));
        }

        UUID encounterId = startEncounter(appointmentId);
        for (String token : new String[] {otherPhysicianToken, adminToken}) {
            mvc.perform(patch("/api/v1/encounters/" + encounterId)
                    .header(HttpHeaders.AUTHORIZATION, bearer(token))
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(json(Map.of("status", "COMPLETED"))))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("ACCESS_DENIED"));
        }
    }

    @Test
    void cancelledAppointmentCannotStart() throws Exception {
        UUID appointmentId = bookViaApi(slot(10, 30));
        mvc.perform(post("/api/v1/appointments/" + appointmentId + "/cancel")
                .header(HttpHeaders.AUTHORIZATION, bearer(receptionistToken)))
            .andExpect(status().isOk());

        mvc.perform(post("/api/v1/encounters")
                .header(HttpHeaders.AUTHORIZATION, bearer(physicianToken))
                .contentType(MediaType.APPLICATION_JSON)
                .content(json(Map.of("appointmentId", appointmentId.toString()))))
            .andExpect(status().isConflict())
            .andExpect(jsonPath("$.code").value("ENCOUNTER_STATE_CONFLICT"));
    }

    @Test
    void completeEndpointReturns409EncounterStateConflictWhenAlreadyCompleted() throws Exception {
        UUID appointmentId = bookViaApi(slot(10, 45));
        UUID encounterId = startEncounter(appointmentId);

        mvc.perform(patch("/api/v1/encounters/" + encounterId)
                .header(HttpHeaders.AUTHORIZATION, bearer(physicianToken))
                .contentType(MediaType.APPLICATION_JSON)
                .content(json(Map.of("status", "COMPLETED"))))
            .andExpect(status().isOk());

        mvc.perform(patch("/api/v1/encounters/" + encounterId)
                .header(HttpHeaders.AUTHORIZATION, bearer(physicianToken))
                .contentType(MediaType.APPLICATION_JSON)
                .content(json(Map.of("status", "COMPLETED"))))
            .andExpect(status().isConflict())
            .andExpect(jsonPath("$.code").value("ENCOUNTER_STATE_CONFLICT"));
    }
}
