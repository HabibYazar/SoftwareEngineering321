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
import java.time.LocalDate;
import java.time.LocalTime;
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

    /** Randevu bugüne taşınır: ileri günün randevusu başlatılamaz (#304). */
    private UUID bookToday(int hour, int minute) throws Exception {
        UUID appointmentId = bookViaApi(slot(hour, minute));
        moveAppointment(appointmentId, LocalDate.now(ZONE), LocalTime.of(hour, minute));
        return appointmentId;
    }

    private org.springframework.test.web.servlet.ResultActions start(UUID appointmentId, String token) throws Exception {
        return mvc.perform(post("/api/v1/encounters").header(HttpHeaders.AUTHORIZATION, bearer(token))
            .contentType(MediaType.APPLICATION_JSON).content(json(Map.of("appointmentId", appointmentId.toString()))));
    }

    private org.springframework.test.web.servlet.ResultActions complete(UUID encounterId) throws Exception {
        return mvc.perform(patch("/api/v1/encounters/" + encounterId).header(HttpHeaders.AUTHORIZATION, bearer(physicianToken))
            .contentType(MediaType.APPLICATION_JSON).content(json(Map.of("status", "COMPLETED"))));
    }

    private void saveNote(UUID encounterId, Map<String, Object> note) throws Exception {
        mvc.perform(put("/api/v1/encounters/" + encounterId + "/clinical-note").header(HttpHeaders.AUTHORIZATION, bearer(physicianToken))
                .contentType(MediaType.APPLICATION_JSON).content(json(note)))
            .andExpect(status().isOk());
    }

    private String statusOf(String table, UUID id) {
        return database().admin().sql("SELECT status FROM " + table + " WHERE id = ?").param(id).query(String.class).single();
    }

    /** #304: ileri günün randevusu 409 alır ve hiçbir şey değişmez; bugünkü ve geçmiş randevu başlatılır. */
    @Test
    void futureDayAppointmentsCannotStartButTodayAndPastOnesCan() throws Exception {
        UUID future = bookViaApi(slot(9, 0));
        start(future, physicianToken).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("FUTURE_APPOINTMENT"));
        assertThat(statusOf("appointments", future)).isEqualTo("SCHEDULED");
        assertThat(database().admin().sql("SELECT count(*) FROM encounters WHERE appointment_id = ?").param(future)
            .query(Long.class).single()).isZero();

        UUID laterToday = bookToday(9, 15);
        moveAppointment(laterToday, LocalDate.now(ZONE), LocalTime.of(23, 45));
        start(laterToday, physicianToken).andExpect(status().isCreated());
        UUID past = bookViaApi(slot(9, 30));
        moveAppointment(past, LocalDate.now(ZONE).minusDays(3), LocalTime.of(9, 30));
        start(past, physicianToken).andExpect(status().isCreated());
    }

    /** #304: geçmişte (US-18) ziyaret tarihi randevunun başlangıcıdır, muayenenin sisteme girildiği an değil. */
    @Test
    void historyShowsTheAppointmentStartAsTheVisitDate() throws Exception {
        UUID past = bookViaApi(slot(13, 0));
        java.time.Instant visit = LocalDate.now(ZONE).minusDays(5).atTime(13, 0).atZone(ZONE).toInstant();
        moveAppointment(past, LocalDate.now(ZONE).minusDays(5), LocalTime.of(13, 0));
        start(past, physicianToken).andExpect(status().isCreated());

        mvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders
                .get("/api/v1/patients/" + patientId + "/examinations").header(HttpHeaders.AUTHORIZATION, bearer(physicianToken)))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$[0].appointmentId").value(past.toString()))
            .andExpect(jsonPath("$[0].visitDate").value(visit.toString()))
            .andExpect(jsonPath("$[0].startedAt").value(org.hamcrest.Matchers.not(visit.toString())));
    }

    /** #302: not veya tanı yoksa tamamlama 409 DIAGNOSIS_REQUIRED alır; randevu ve muayene etkin kalır. */
    @Test
    void completionWithoutASavedDiagnosisIsRejectedAndNothingChanges() throws Exception {
        UUID appointmentId = bookToday(9, 45);
        UUID encounterId = UUID.fromString(JSON.readTree(start(appointmentId, physicianToken).andExpect(status().isCreated())
            .andReturn().getResponse().getContentAsString()).get("id").asText());

        complete(encounterId).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("DIAGNOSIS_REQUIRED"))
            .andExpect(jsonPath("$.detail").value("Save a clinical note with a diagnosis before completing the examination."));
        assertThat(statusOf("appointments", appointmentId)).isEqualTo("IN_EXAMINATION");
        assertThat(statusOf("encounters", encounterId)).isEqualTo("IN_EXAMINATION");

        // Yalnızca ICD-10 kodu seçilen not da tanılıdır: backend kodun adını tanı metnine yazar.
        String code = database().admin().sql("SELECT code FROM icd10_codes WHERE is_active ORDER BY code LIMIT 1")
            .query(String.class).single();
        saveNote(encounterId, Map.of("complaint", "Sentetik şikâyet", "findings", "Sentetik bulgu", "icd10Code", code));
        complete(encounterId).andExpect(status().isOk()).andExpect(jsonPath("$.status").value("COMPLETED"));
        assertThat(statusOf("appointments", appointmentId)).isEqualTo("COMPLETED");
    }

    /**
     * #302 / #108: commit anında oluşan gerçek bir HB005 hatası 409 ENCOUNTER_STATE_CONFLICT döner ve randevu ile
     * muayene birlikte geri alınır. Bu muayeneye özel geçici bir tetikleyici, tamamlama sırasında muayeneyi etkin
     * bırakır; V13'ün ertelenmiş kuralı COMMIT'te tutarsızlığı yakalar.
     */
    @Test
    void commitTimeCompletionRuleViolationIsA409AndRollsBackBothRows() throws Exception {
        UUID appointmentId = bookToday(10, 0);
        UUID encounterId = startEncounter(appointmentId);
        saveNote(encounterId, Map.of("complaint", "Sentetik şikâyet", "findings", "Sentetik bulgu", "diagnosis", "Sentetik tanı"));
        String trigger = "trg_test_keep_open_" + encounterId.toString().replace("-", "");
        database().admin().sql("""
                CREATE FUNCTION %1$s() RETURNS trigger LANGUAGE plpgsql AS $f$
                BEGIN NEW.status := 'IN_EXAMINATION'; NEW.completed_at := NULL; RETURN NEW; END $f$;
                CREATE TRIGGER %1$s BEFORE UPDATE ON encounters FOR EACH ROW WHEN (NEW.id = '%2$s')
                    EXECUTE FUNCTION %1$s();
                """.formatted(trigger, encounterId)).update();
        try {
            complete(encounterId).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("ENCOUNTER_STATE_CONFLICT"));
        } finally {
            database().admin().sql("DROP TRIGGER %1$s ON encounters; DROP FUNCTION %1$s();".formatted(trigger)).update();
        }
        assertThat(statusOf("appointments", appointmentId)).isEqualTo("IN_EXAMINATION");
        assertThat(statusOf("encounters", encounterId)).isEqualTo("IN_EXAMINATION");
        complete(encounterId).andExpect(status().isOk());
    }

    @Test
    void startAndCompleteLifecycleTransitionsAppointmentAndEncounterTogether() throws Exception {
        UUID appointmentId = bookToday(10, 15);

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
        UUID appointmentId = bookToday(10, 30);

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
        saveNote(encounterId, Map.of("complaint", "Sentetik şikâyet", "findings", "Sentetik bulgu", "diagnosis", "Sentetik tanı"));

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
