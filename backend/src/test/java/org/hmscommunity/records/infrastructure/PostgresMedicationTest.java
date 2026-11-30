package org.hmscommunity.records.infrastructure;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.hmscommunity.testsupport.ApiTestSupport.bearer;
import static org.hmscommunity.testsupport.ApiTestSupport.json;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.sql.SQLException;
import java.time.LocalDate;
import java.util.LinkedHashMap;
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

/** US-17.3 (#133): ilaç geçmişi, gerçek PostgreSQL ve gerçek oturumlarla. */
@RequiresPostgres
class PostgresMedicationTest extends PostgresAppointmentSupport {

    private static final LocalDate TODAY = LocalDate.now(ZONE);
    private String physicianToken;

    @BeforeEach
    void signIn() throws Exception {
        physicianToken = login(physician);
    }

    private String path() {
        return "/api/v1/patients/" + patientId + "/medications";
    }

    private ResultActions send(MockHttpServletRequestBuilder request, String token, Map<String, Object> body) throws Exception {
        return mvc.perform(request.header(HttpHeaders.AUTHORIZATION, bearer(token))
            .contentType(MediaType.APPLICATION_JSON).content(json(body)));
    }

    private ResultActions list(String token) throws Exception {
        return mvc.perform(get(path()).header(HttpHeaders.AUTHORIZATION, bearer(token)));
    }

    private static Map<String, Object> medication(String name, LocalDate start, LocalDate end) {
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("name", name);
        body.put("dosage", "Sentetik 1x1");
        body.put("startDate", start.toString());
        if (end != null) {
            body.put("endDate", end.toString());
        }
        return body;
    }

    private UUID add(Map<String, Object> body) throws Exception {
        String response = send(post(path()), physicianToken, body).andExpect(status().isCreated())
            .andReturn().getResponse().getContentAsString();
        return UUID.fromString(new ObjectMapper().readTree(response).get("id").asText());
    }

    private long count() {
        return database().admin().sql("SELECT count(*) FROM patient_medications WHERE patient_id = ?").param(patientId)
            .query(Long.class).single();
    }

    @Test
    void currentAndPastMedicationsArePersistedWithTheirDates() throws Exception {
        add(medication("Sentetik Geçmiş", TODAY.minusDays(30), TODAY.minusDays(1)));
        add(medication("Sentetik Güncel", TODAY.minusDays(60), null));

        list(physicianToken).andExpect(status().isOk())
            .andExpect(jsonPath("$.length()").value(2))
            .andExpect(jsonPath("$[0].name").value("Sentetik Güncel"))
            .andExpect(jsonPath("$[0].status").value("CURRENT"))
            .andExpect(jsonPath("$[0].dosage").value("Sentetik 1x1"))
            .andExpect(jsonPath("$[0].startDate").value(TODAY.minusDays(60).toString()))
            .andExpect(jsonPath("$[0].endDate").doesNotExist())
            .andExpect(jsonPath("$[1].name").value("Sentetik Geçmiş"))
            .andExpect(jsonPath("$[1].status").value("PAST"))
            .andExpect(jsonPath("$[1].endDate").value(TODAY.minusDays(1).toString()));
    }

    @Test
    void endingAMedicationMovesItToThePastAndIsVersioned() throws Exception {
        UUID id = add(medication("Sentetik", TODAY.minusDays(10), null));
        Map<String, Object> ended = medication("Sentetik", TODAY.minusDays(10), TODAY.minusDays(1));
        ended.put("version", 0);

        send(put(path() + "/" + id), physicianToken, ended).andExpect(status().isOk())
            .andExpect(jsonPath("$.status").value("PAST")).andExpect(jsonPath("$.version").value(1));
        send(put(path() + "/" + id), login(otherPhysician), ended).andExpect(status().isConflict())
            .andExpect(jsonPath("$.code").value("CONCURRENT_UPDATE"));
        send(put("/api/v1/patients/" + UUID.randomUUID() + "/medications/" + id), physicianToken, ended)
            .andExpect(status().isNotFound()).andExpect(jsonPath("$.code").value("MEDICATION_NOT_FOUND"));
    }

    @Test
    void invalidMedicationsStoreNothing() throws Exception {
        send(post(path()), physicianToken, medication("Sentetik", TODAY, TODAY.minusDays(1))).andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.errors[0].field").value("endDate"));
        send(post(path()), physicianToken, medication("Sentetik", TODAY.plusDays(1), null)).andExpect(status().isBadRequest());
        send(post(path()), physicianToken, Map.of("name", "Sentetik", "startDate", "01.01.2026"))
            .andExpect(status().isBadRequest()).andExpect(jsonPath("$.errors[0].field").value("startDate"));
        send(post("/api/v1/patients/" + UUID.randomUUID() + "/medications"), physicianToken,
            medication("Sentetik", TODAY, null)).andExpect(status().isNotFound());
        assertThat(count()).isZero();
    }

    @Test
    void onlyPhysiciansMayReadOrWrite() throws Exception {
        mvc.perform(get(path())).andExpect(status().isUnauthorized());
        for (StaffRole role : new StaffRole[] {StaffRole.RECEPTIONIST, StaffRole.NURSE, StaffRole.PATIENT_CARE_ASSISTANT,
                StaffRole.LAB_TECHNICIAN, StaffRole.CLEANING_STAFF}) {
            String token = login(role);
            list(token).andExpect(status().isForbidden());
            send(post(path()), token, medication("Sentetik", TODAY, null)).andExpect(status().isForbidden());
        }
        assertThat(count()).isZero();
    }

    @Test
    void databaseEnforcesPeriodsPermissionsAndIdentity() throws Exception {
        UUID id = add(medication("Sentetik", TODAY, null));
        String asPhysician = "SELECT hms_set_context('%s', NULL); ".formatted(physician.accountId());
        String insert = "INSERT INTO patient_medications (patient_id, name, start_date, end_date) VALUES ('%s', '%s', '%s', %s)";

        assertRejected(asPhysician + insert.formatted(patientId, "Sentetik", "2026-01-02", "'2026-01-01'"), "23514");
        assertRejected(asPhysician + insert.formatted(patientId, " ", "2026-01-02", "NULL"), "HV001");
        assertRejected(asPhysician + insert.formatted(patientId, "Sentetik", "1899-12-31", "NULL"), "HV001");
        assertRejected(insert.formatted(patientId, "Sentetik", "2026-01-02", "NULL"), "HA401");
        assertRejected("SELECT hms_set_context('%s', NULL); ".formatted(receptionist.accountId())
            + insert.formatted(patientId, "Sentetik", "2026-01-02", "NULL"), "HA403");
        assertRejected(asPhysician + "UPDATE patient_medications SET patient_id = gen_random_uuid() WHERE id = '" + id + "'", "HC001");
        assertRejected(asPhysician + "DELETE FROM patient_medications", "42501");
    }

    @Test
    void changesAndViewsAreAuditedWithoutMedicalContent() throws Exception {
        add(medication("Sentetik Aspirin", TODAY, null));
        list(physicianToken).andExpect(status().isOk());

        assertThat(auditEventsSinceTestStart("RECORD_CREATE"))
            .filteredOn(event -> "PATIENT_MEDICATION".equals(event.entityType())).singleElement().satisfies(event -> {
                assertThat(event.actorId()).isEqualTo(physician.accountId());
                assertThat(event.details().get("patientId").asText()).isEqualTo(patientId.toString());
            });
        assertThat(auditEventsSinceTestStart("RECORD_VIEW")).singleElement().satisfies(event ->
            assertThat(event.details().get("section").asText()).isEqualTo("MEDICATIONS"));
        assertThat(auditEventsSinceTestStart()).allSatisfy(event ->
            assertThat(event.details().toString()).doesNotContain("Aspirin"));
    }

    private static void assertRejected(String statements, String state) {
        assertThatThrownBy(() -> inTransaction(statements)).isInstanceOfSatisfying(SQLException.class, failure ->
            assertThat(failure.getSQLState()).as(failure.getMessage()).isEqualTo(state));
    }
}
