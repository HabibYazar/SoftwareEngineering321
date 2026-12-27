package org.hmscommunity.laboratory;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hmscommunity.testsupport.ApiTestSupport.bearer;
import static org.hmscommunity.testsupport.ApiTestSupport.json;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.math.BigDecimal;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import org.hmscommunity.security.StaffRole;
import org.hmscommunity.testsupport.PostgresAppointmentSupport;
import org.hmscommunity.testsupport.RequiresPostgres;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.ResultActions;

/** US-19 to US-21 (#153): laboratory requests, worklist and result entry against real PostgreSQL (V16). */
@RequiresPostgres
class PostgresLaboratoryTest extends PostgresAppointmentSupport {

    private static final ObjectMapper JSON = new ObjectMapper();

    private String physicianToken;
    private String labToken;
    private UUID appointmentId;
    private UUID encounterId;

    @BeforeEach
    void startExamination() throws Exception {
        physicianToken = login(physician);
        labToken = login(StaffRole.LAB_TECHNICIAN);
        appointmentId = bookViaApi(slot(10, 0));
        encounterId = startEncounter(appointmentId);
    }

    private ResultActions request(String token, UUID encounter, String testCode) throws Exception {
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("encounterId", encounter.toString());
        body.put("testCode", testCode);
        return mvc.perform(post("/api/v1/lab-orders").header(HttpHeaders.AUTHORIZATION, bearer(token))
            .contentType(MediaType.APPLICATION_JSON).content(json(body)));
    }

    private UUID requested(String testCode) throws Exception {
        String response = request(physicianToken, encounterId, testCode).andExpect(status().isCreated())
            .andReturn().getResponse().getContentAsString();
        return UUID.fromString(JSON.readTree(response).get("id").asText());
    }

    private ResultActions enter(String token, UUID orderId, Object value, String unit, String note) throws Exception {
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("resultValue", value);
        if (unit != null) {
            body.put("unit", unit);
        }
        if (note != null) {
            body.put("note", note);
        }
        return mvc.perform(post("/api/v1/lab-orders/" + orderId + "/results").header(HttpHeaders.AUTHORIZATION, bearer(token))
            .contentType(MediaType.APPLICATION_JSON).content(json(body)));
    }

    private JsonNode worklist() throws Exception {
        return JSON.readTree(mvc.perform(get("/api/v1/lab-orders/pending").header(HttpHeaders.AUTHORIZATION, bearer(labToken)))
            .andExpect(status().isOk()).andReturn().getResponse().getContentAsString());
    }

    private Map<String, Object> row(UUID orderId) {
        return database().admin().sql("SELECT status, result_value, result_flag, unit, reference_low, reference_high, "
                + "resulted_by, completed_at FROM lab_requests WHERE id = ?")
            .param(orderId).query().singleRow();
    }

    private static boolean contains(JsonNode list, UUID orderId) {
        for (JsonNode item : list) {
            if (item.get("id").asText().equals(orderId.toString())) {
                return true;
            }
        }
        return false;
    }

    @Test
    void pendingRequestIsShownWithPatientAndTestAndSavingTheResultCompletesIt() throws Exception {
        UUID orderId = requested("WBC");

        JsonNode pending = worklist();
        JsonNode item = null;
        for (JsonNode candidate : pending) {
            if (candidate.get("id").asText().equals(orderId.toString())) {
                item = candidate;
            }
        }
        assertThat(item).isNotNull();
        assertThat(item.get("status").asText()).isEqualTo("REQUESTED");
        assertThat(item.get("patientId").asText()).isEqualTo(patientId.toString());
        assertThat(item.get("patientName").asText()).isNotBlank();
        assertThat(item.get("test").get("code").asText()).isEqualTo("WBC");
        assertThat(item.get("test").get("name").asText()).contains("White blood cells");
        assertThat(item.get("test").get("unit").asText()).isEqualTo("10^3/µL");
        assertThat(item.has("result")).isFalse();

        enter(labToken, orderId, "3.5", "10^3/µL", "Synthetic note")
            .andExpect(status().isCreated())
            .andExpect(jsonPath("$.id").value(orderId.toString()))
            .andExpect(jsonPath("$.resultValue").value("3.5"))
            .andExpect(jsonPath("$.flag").value("LOW"))
            .andExpect(jsonPath("$.outOfRange").value(true))
            .andExpect(jsonPath("$.unit").value("10^3/µL"))
            .andExpect(jsonPath("$.note").value("Synthetic note"));

        Map<String, Object> stored = row(orderId);
        assertThat(stored.get("status")).isEqualTo("COMPLETED");
        assertThat((BigDecimal) stored.get("result_value")).isEqualByComparingTo("3.5");
        assertThat(stored.get("result_flag")).isEqualTo("LOW");
        assertThat(stored.get("resulted_by")).isNotNull();
        assertThat(stored.get("completed_at")).isNotNull();
        assertThat(contains(worklist(), orderId)).as("completed requests leave the worklist").isFalse();
    }

    /** V16 seeded ranges; the range is closed, so a value on a limit is NORMAL. */
    @ParameterizedTest(name = "{0} {1} -> {2}")
    @CsvSource({
        "HGB, 11.9, LOW", "HGB, 12.0, NORMAL", "HGB, 17.5, NORMAL", "HGB, 17.6, HIGH",
        "GLU, 69, LOW", "GLU, 99, NORMAL", "GLU, 140, HIGH", "ALT, 0, NORMAL", "CRP, 5.0001, HIGH"})
    void numericResultsAreClassifiedAgainstTheSeededReferenceRange(String test, String value, String flag) throws Exception {
        UUID orderId = requested(test);
        enter(labToken, orderId, new BigDecimal(value), null, null)
            .andExpect(status().isCreated())
            .andExpect(jsonPath("$.flag").value(flag))
            .andExpect(jsonPath("$.outOfRange").value(!flag.equals("NORMAL")));
        assertThat(row(orderId).get("result_flag")).isEqualTo(flag);
    }

    @Test
    void theRequestingPhysicianReadsTheResultAndTheExaminationsRequests() throws Exception {
        UUID orderId = requested("K");
        enter(labToken, orderId, "5.4", null, null).andExpect(status().isCreated());

        mvc.perform(get("/api/v1/lab-orders/" + orderId + "/results").header(HttpHeaders.AUTHORIZATION, bearer(physicianToken)))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.flag").value("HIGH"))
            .andExpect(jsonPath("$.referenceLow").value(3.5))
            .andExpect(jsonPath("$.referenceHigh").value(5.1));
        mvc.perform(get("/api/v1/lab-orders").param("encounterId", encounterId.toString())
                .header(HttpHeaders.AUTHORIZATION, bearer(physicianToken)))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$[0].id").value(orderId.toString()))
            .andExpect(jsonPath("$[0].status").value("COMPLETED"))
            .andExpect(jsonPath("$[0].result.flag").value("HIGH"));
        assertThat(auditEventsSinceTestStart("RECORD_VIEW")).anySatisfy(event -> {
            assertThat(event.details().get("section").asText()).isEqualTo("LAB_RESULTS");
            assertThat(event.details().toString()).doesNotContain("5.4");
        });
    }

    @Test
    void pendingResultIsNotFoundAndASecondEntryIsAConflictThatKeepsTheFirstValue() throws Exception {
        UUID orderId = requested("NA");
        mvc.perform(get("/api/v1/lab-orders/" + orderId + "/results").header(HttpHeaders.AUTHORIZATION, bearer(physicianToken)))
            .andExpect(status().isNotFound()).andExpect(jsonPath("$.code").value("LAB_RESULT_NOT_FOUND"));

        enter(labToken, orderId, "140", null, null).andExpect(status().isCreated());
        enter(labToken, orderId, "150", null, null)
            .andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("LAB_REQUEST_STATE_CONFLICT"));
        assertThat((BigDecimal) row(orderId).get("result_value")).isEqualByComparingTo("140");
    }

    @Test
    void concurrentEntriesForOneRequestStoreExactlyOneResult() throws Exception {
        UUID orderId = requested("PLT");
        ExecutorService pool = Executors.newFixedThreadPool(2);
        try {
            Callable<Integer> first = () -> enter(labToken, orderId, "100", null, null).andReturn().getResponse().getStatus();
            Callable<Integer> second = () -> enter(labToken, orderId, "500", null, null).andReturn().getResponse().getStatus();
            List<Future<Integer>> results = pool.invokeAll(List.of(first, second));
            assertThat(List.of(results.get(0).get(), results.get(1).get())).containsExactlyInAnyOrder(201, 409);
        } finally {
            pool.shutdownNow();
        }
        assertThat(row(orderId).get("status")).isEqualTo("COMPLETED");
    }

    @Test
    void invalidResultsAreRejectedWithoutChangingTheRequest() throws Exception {
        UUID orderId = requested("CREA");
        enter(labToken, orderId, "-1", null, null).andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.errors[0].field").value("resultValue"));
        enter(labToken, orderId, "abc", null, null).andExpect(status().isBadRequest());
        enter(labToken, orderId, "1.12345", null, null).andExpect(status().isBadRequest());
        enter(labToken, orderId, "1000000", null, null).andExpect(status().isBadRequest());
        enter(labToken, orderId, null, null, null).andExpect(status().isBadRequest());
        enter(labToken, orderId, "1.0", "mmol/L", null).andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.errors[0].field").value("unit"));
        enter(labToken, orderId, "1.0", null, "x".repeat(501)).andExpect(status().isBadRequest());
        assertThat(row(orderId).get("status")).isEqualTo("REQUESTED");

        enter(labToken, UUID.randomUUID(), "1.0", null, null).andExpect(status().isNotFound())
            .andExpect(jsonPath("$.code").value("LAB_REQUEST_NOT_FOUND"));
    }

    @Test
    void requestsFollowTheExaminationRules() throws Exception {
        request(physicianToken, encounterId, "NOPE").andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.errors[0].field").value("testCode"));
        request(physicianToken, UUID.randomUUID(), "HGB").andExpect(status().isNotFound());
        requested("TSH");
        request(physicianToken, encounterId, "TSH").andExpect(status().isConflict());
        // Only the physician of the examination may request (V16, HC002).
        request(login(otherPhysician), encounterId, "HGB").andExpect(status().isForbidden());

        completeEncounter(appointmentId, encounterId);
        request(physicianToken, encounterId, "HGB").andExpect(status().isConflict())
            .andExpect(jsonPath("$.code").value("ENCOUNTER_STATE_CONFLICT"));
    }

    @Test
    void aResultCanBeEnteredAfterTheExaminationIsCompleted() throws Exception {
        UUID orderId = requested("UREA");
        completeEncounter(appointmentId, encounterId);
        enter(labToken, orderId, "30", null, null).andExpect(status().isCreated()).andExpect(jsonPath("$.flag").value("NORMAL"));
    }

    @Test
    void rolePermissionsAreEnforced() throws Exception {
        UUID orderId = requested("CA");
        for (StaffRole role : List.of(StaffRole.RECEPTIONIST, StaffRole.NURSE, StaffRole.CLEANING_STAFF)) {
            String token = login(role);
            enter(token, orderId, "9", null, null).andExpect(status().isForbidden());
            mvc.perform(get("/api/v1/lab-orders/pending").header(HttpHeaders.AUTHORIZATION, bearer(token)))
                .andExpect(status().isForbidden());
        }
        enter(physicianToken, orderId, "9", null, null).andExpect(status().isForbidden());
        request(labToken, encounterId, "HGB").andExpect(status().isForbidden());
        mvc.perform(get("/api/v1/lab-orders/" + orderId + "/results").header(HttpHeaders.AUTHORIZATION, bearer(labToken)))
            .andExpect(status().isForbidden());
        assertThat(row(orderId).get("status")).isEqualTo("REQUESTED");
    }

    @Test
    void theCatalogListsTheSeededTestsInOrder() throws Exception {
        for (String token : List.of(physicianToken, labToken)) {
            mvc.perform(get("/api/v1/lab-tests").header(HttpHeaders.AUTHORIZATION, bearer(token)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(16))
                .andExpect(jsonPath("$[0].code").value("WBC"))
                .andExpect(jsonPath("$[0].nameTr").value("Lökosit (WBC)"))
                .andExpect(jsonPath("$[0].referenceLow").value(4.0))
                .andExpect(jsonPath("$[0].referenceHigh").value(10.0));
        }
    }

    @Test
    void theWorklistRecordsWhichPatientsWereShown() throws Exception {
        requested("HBA1C");
        markAuditStart();
        worklist();
        assertThat(auditEventsSinceTestStart("RECORD_VIEW")).anySatisfy(event -> {
            assertThat(event.entityId()).isEqualTo(patientId);
            assertThat(event.details().get("accessChannel").asText()).isEqualTo("LAB_WORKLIST");
        });
    }
}
