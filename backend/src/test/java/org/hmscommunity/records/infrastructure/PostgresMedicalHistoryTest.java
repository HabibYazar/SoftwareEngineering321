package org.hmscommunity.records.infrastructure;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.hmscommunity.testsupport.ApiTestSupport.bearer;
import static org.hmscommunity.testsupport.ApiTestSupport.json;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.sql.SQLException;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.stream.IntStream;
import org.hmscommunity.common.web.ConcurrentUpdateException;
import org.hmscommunity.records.application.MedicalHistoryInput;
import org.hmscommunity.records.application.MedicalHistoryService;
import org.hmscommunity.security.AuthenticatedStaff;
import org.hmscommunity.security.StaffRole;
import org.hmscommunity.testsupport.PostgresAppointmentSupport;
import org.hmscommunity.testsupport.RequiresPostgres;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.ResultActions;

/** US-17.2 (#126): tıbbi geçmiş ve alerjiler, gerçek PostgreSQL ve gerçek oturumlarla. */
@RequiresPostgres
class PostgresMedicalHistoryTest extends PostgresAppointmentSupport {

    @Autowired MedicalHistoryService service;
    private String physicianToken;

    @BeforeEach
    void signIn() throws Exception {
        physicianToken = login(physician);
    }

    private String path() {
        return "/api/v1/patients/" + patientId + "/medical-history";
    }

    private ResultActions read(String token) throws Exception {
        return mvc.perform(get(path()).header(HttpHeaders.AUTHORIZATION, bearer(token)));
    }

    private ResultActions save(String token, Map<String, Object> body) throws Exception {
        return mvc.perform(put(path()).header(HttpHeaders.AUTHORIZATION, bearer(token))
            .contentType(MediaType.APPLICATION_JSON).content(json(body)));
    }

    private static Map<String, Object> history(long version) {
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("chronicConditions", List.of("Sentetik Astım"));
        body.put("previousIllnesses", List.of("Sentetik Zatürre"));
        body.put("surgeries", List.of("Sentetik Apandisit ameliyatı"));
        body.put("allergies", List.of(
            Map.of("type", "FOOD", "substance", "Sentetik Fıstık"),
            Map.of("type", "DRUG", "substance", "Sentetik Penisilin", "notes", "Sentetik döküntü")));
        body.put("version", version);
        return body;
    }

    private long rows(String table, String condition) {
        return database().admin().sql("SELECT count(*) FROM " + table + " WHERE patient_id = ? AND " + condition)
            .param(patientId).query(Long.class).single();
    }

    @Test
    void historyIsPersistedAndReturnedWithStructuredAllergyWarnings() throws Exception {
        read(physicianToken).andExpect(status().isOk())
            .andExpect(content().string(org.hamcrest.Matchers.containsString("\"lastUpdatedAt\":null")))
            .andExpect(jsonPath("$.version").value(0))
            .andExpect(jsonPath("$.hasAllergies").value(false));

        save(physicianToken, history(0)).andExpect(status().isOk()).andExpect(jsonPath("$.version").value(1));

        read(physicianToken).andExpect(status().isOk())
            .andExpect(jsonPath("$.patientId").value(patientId.toString()))
            .andExpect(jsonPath("$.chronicConditions[0]").value("Sentetik Astım"))
            .andExpect(jsonPath("$.previousIllnesses[0]").value("Sentetik Zatürre"))
            .andExpect(jsonPath("$.surgeries[0]").value("Sentetik Apandisit ameliyatı"))
            .andExpect(jsonPath("$.allergies.length()").value(2))
            .andExpect(jsonPath("$.allergies[0].type").value("DRUG"))
            .andExpect(jsonPath("$.allergies[0].substance").value("Sentetik Penisilin"))
            .andExpect(jsonPath("$.allergies[0].notes").value("Sentetik döküntü"))
            .andExpect(jsonPath("$.allergies[1].type").value("FOOD"))
            .andExpect(jsonPath("$.hasAllergies").value(true))
            .andExpect(jsonPath("$.hasDrugAllergies").value(true))
            .andExpect(jsonPath("$.lastUpdatedAt").isNotEmpty());
    }

    @Test
    void removedEntriesAreKeptAsRemovedAndUnchangedOnesAreNotRewritten() throws Exception {
        save(physicianToken, history(0)).andExpect(status().isOk());
        Map<String, Object> changed = history(1);
        changed.put("surgeries", List.of());
        changed.put("allergies", List.of(Map.of("type", "DRUG", "substance", "sentetik penisilin")));

        save(physicianToken, changed).andExpect(status().isOk())
            .andExpect(jsonPath("$.version").value(2))
            .andExpect(jsonPath("$.surgeries").isEmpty())
            .andExpect(jsonPath("$.allergies.length()").value(1))
            .andExpect(jsonPath("$.allergies[0].substance").value("sentetik penisilin"))
            .andExpect(jsonPath("$.allergies[0].notes").doesNotExist());

        assertThat(rows("medical_history_entries", "removed_at IS NOT NULL")).isEqualTo(1);
        assertThat(rows("medical_history_entries", "version = 0")).isEqualTo(2);
        assertThat(rows("patient_allergies", "removed_at IS NULL")).isEqualTo(1);
        assertThat(rows("patient_allergies", "removed_at IS NOT NULL")).isEqualTo(1);

        // Kaldırılan satır yeniden eklenebilir; eski satır geçmişte kalır.
        Map<String, Object> again = history(2);
        save(physicianToken, again).andExpect(status().isOk()).andExpect(jsonPath("$.allergies.length()").value(2));
        assertThat(rows("patient_allergies", "true")).isEqualTo(3);
    }

    @Test
    void invalidRequestsStoreNothing() throws Exception {
        Map<String, Object> missingAllergies = history(0);
        missingAllergies.remove("allergies");
        save(physicianToken, missingAllergies).andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.errors[0].field").value("allergies"));
        Map<String, Object> unknownType = history(0);
        unknownType.put("allergies", List.of(Map.of("type", "POLLEN", "substance", "Sentetik")));
        save(physicianToken, unknownType).andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.errors[0].field").value("allergies[0].type"));

        assertThat(rows("patient_medical_histories", "true")).isZero();
        mvc.perform(put("/api/v1/patients/" + UUID.randomUUID() + "/medical-history")
                .header(HttpHeaders.AUTHORIZATION, bearer(physicianToken))
                .contentType(MediaType.APPLICATION_JSON).content(json(history(0))))
            .andExpect(status().isNotFound()).andExpect(jsonPath("$.code").value("PATIENT_NOT_FOUND"));
    }

    @Test
    void staleVersionIsAConflictAndTheWholeUpdateIsRolledBack() throws Exception {
        save(physicianToken, history(0)).andExpect(status().isOk());

        Map<String, Object> stale = history(0);
        stale.put("allergies", List.of());
        save(login(otherPhysician), stale).andExpect(status().isConflict())
            .andExpect(jsonPath("$.code").value("CONCURRENT_UPDATE"));

        read(physicianToken).andExpect(jsonPath("$.version").value(1)).andExpect(jsonPath("$.allergies.length()").value(2));
    }

    @Test
    void concurrentFirstSavesSucceedExactlyOnce() throws Exception {
        AuthenticatedStaff actor = signedIn(physician);
        ExecutorService pool = Executors.newFixedThreadPool(6);
        CountDownLatch start = new CountDownLatch(1);
        List<Future<Boolean>> results = new ArrayList<>();
        IntStream.range(0, 6).forEach(i -> {
            Callable<Boolean> task = () -> {
                start.await();
                try {
                    service.record(patientId, new MedicalHistoryInput(List.of("Sentetik " + i), List.of(), List.of(),
                        List.of(), 0L), actor);
                    return true;
                } catch (ConcurrentUpdateException conflict) {
                    return false;
                }
            };
            results.add(pool.submit(task));
        });
        start.countDown();
        int successes = 0;
        for (Future<Boolean> result : results) {
            successes += result.get() ? 1 : 0;
        }
        pool.shutdown();

        assertThat(successes).isEqualTo(1);
        assertThat(rows("medical_history_entries", "true")).isEqualTo(1);
    }

    @Test
    void onlyClinicalRolesMayReadOrWrite() throws Exception {
        mvc.perform(get(path())).andExpect(status().isUnauthorized());
        for (StaffRole role : new StaffRole[] {StaffRole.RECEPTIONIST, StaffRole.NURSE, StaffRole.PATIENT_CARE_ASSISTANT,
                StaffRole.LAB_TECHNICIAN, StaffRole.CLEANING_STAFF}) {
            String token = login(role);
            read(token).andExpect(status().isForbidden()).andExpect(jsonPath("$.code").value("ACCESS_DENIED"));
            save(token, history(0)).andExpect(status().isForbidden());
        }
        assertThat(rows("patient_medical_histories", "true")).isZero();
    }

    @Test
    void accessAndChangesAreAuditedWithoutMedicalContent() throws Exception {
        save(physicianToken, history(0)).andExpect(status().isOk());
        Map<String, Object> changed = history(1);
        changed.put("allergies", List.of());
        save(physicianToken, changed).andExpect(status().isOk());
        read(physicianToken).andExpect(status().isOk());

        assertThat(auditEventsSinceTestStart("RECORD_CREATE"))
            .filteredOn(event -> patientId.toString().equals(event.details().path("patientId").asText()))
            .extracting(AuditRow::entityType)
            .containsExactlyInAnyOrder("MEDICAL_RECORD", "MEDICAL_HISTORY_ENTRY", "MEDICAL_HISTORY_ENTRY",
                "MEDICAL_HISTORY_ENTRY", "PATIENT_ALLERGY", "PATIENT_ALLERGY");
        assertThat(auditEventsSinceTestStart("RECORD_UPDATE")).hasSize(2).allSatisfy(event -> {
            assertThat(event.entityType()).isEqualTo("PATIENT_ALLERGY");
            assertThat(event.details().get("fields").toString()).isEqualTo("[\"removed_at\"]");
            assertThat(event.actorId()).isEqualTo(physician.accountId());
        });
        assertThat(auditEventsSinceTestStart("RECORD_VIEW")).singleElement().satisfies(event -> {
            assertThat(event.entityType()).isEqualTo("MEDICAL_RECORD");
            assertThat(event.entityId()).isEqualTo(patientId);
            assertThat(event.details().get("section").asText()).isEqualTo("HISTORY");
        });
        assertThat(auditEventsSinceTestStart()).allSatisfy(event ->
            assertThat(event.details().toString()).doesNotContain("Penisilin").doesNotContain("Astım").doesNotContain("döküntü"));
    }

    /** Uygulama katmanı atlansa bile veritabanı kuralları geçerlidir. */
    @Test
    void databaseEnforcesPermissionsValidationAndRemoval() throws Exception {
        save(physicianToken, history(0)).andExpect(status().isOk());
        String insert = "INSERT INTO patient_allergies (patient_id, type, substance) VALUES ('%s', '%s', '%s')";
        String asPhysician = "SELECT hms_set_context('%s', NULL); ".formatted(physician.accountId());

        assertRejected(insert.formatted(patientId, "DRUG", "Sentetik"), "HA401");
        assertRejected("SELECT hms_set_context('%s', NULL); ".formatted(database().accountId(StaffRole.NURSE))
            + insert.formatted(patientId, "DRUG", "Sentetik"), "HA403");
        assertRejected(asPhysician + insert.formatted(patientId, "POLLEN", "Sentetik"), "HV001");
        assertRejected(asPhysician + insert.formatted(patientId, "DRUG", "x".repeat(201)), "HV001");
        assertRejected(asPhysician + insert.formatted(patientId, "DRUG", "SENTETİK PENİSİLİN"), "23505");
        assertRejected(asPhysician + insert.formatted(UUID.randomUUID(), "DRUG", "Sentetik"), "23503");
        assertRejected(asPhysician + "DELETE FROM patient_allergies", "42501");

        inTransaction(asPhysician + "UPDATE patient_allergies SET removed_at = now() WHERE patient_id = '" + patientId + "'");
        assertRejected(asPhysician + "UPDATE patient_allergies SET removed_at = NULL WHERE patient_id = '" + patientId + "'",
            "HC001");
        assertRejected(asPhysician + "UPDATE medical_history_entries SET patient_id = gen_random_uuid() WHERE patient_id = '"
            + patientId + "'", "HC001");
    }

    /** US-03: hastanın gerekçeli tam silinmesi tıbbi kaydı da siler; içerik denetim kaydına kopyalanmaz. */
    @Test
    void completePatientDeletionRemovesTheMedicalRecord() throws Exception {
        save(physicianToken, history(0)).andExpect(status().isOk());

        database().asAdministrator("PERFORM patient_delete(?, 'Sentetik silme nedeni')", patientId);

        assertThat(rows("patient_medical_histories", "true")).isZero();
        assertThat(rows("patient_allergies", "true")).isZero();
        assertThat(auditEventsSinceTestStart("RECORD_DELETE"))
            .filteredOn(event -> "PATIENT_ALLERGY".equals(event.entityType())).hasSize(2)
            .allSatisfy(event -> {
                assertThat(event.details().get("reason").asText()).isEqualTo("Sentetik silme nedeni");
                assertThat(event.details().toString()).doesNotContain("Penisilin").doesNotContain("Fıstık");
            });
        read(physicianToken).andExpect(status().isNotFound());
    }

    private void assertRejected(String statements, String state) {
        assertThatThrownBy(() -> inTransaction(statements)).isInstanceOfSatisfying(SQLException.class, failure ->
            assertThat(failure.getSQLState()).as(failure.getMessage()).isEqualTo(state));
    }
}
