package org.hmscommunity.records.infrastructure;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.hmscommunity.testsupport.ApiTestSupport.bearer;
import static org.hmscommunity.testsupport.ApiTestSupport.json;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.SQLException;
import java.sql.Statement;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import org.hmscommunity.records.application.ClinicalNoteInput;
import org.hmscommunity.records.application.ClinicalNoteService;
import org.hmscommunity.records.application.RecordLockedException;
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

/** US-17.1 (#119): muayene notu ve tanı, gerçek PostgreSQL ve gerçek oturumlarla. */
@RequiresPostgres
class PostgresClinicalNoteTest extends PostgresAppointmentSupport {

    @Autowired ClinicalNoteService service;
    private String physicianToken;
    private UUID appointmentId;
    private UUID encounterId;

    @BeforeEach
    void startExamination() throws Exception {
        physicianToken = login(physician);
        appointmentId = bookViaApi(slot(10, 0));
        encounterId = startEncounter(appointmentId);
    }

    private ResultActions save(UUID encounter, String token, Map<String, Object> body) throws Exception {
        return mvc.perform(put("/api/v1/encounters/" + encounter + "/clinical-note")
            .header(HttpHeaders.AUTHORIZATION, bearer(token)).contentType(MediaType.APPLICATION_JSON).content(json(body)));
    }

    private ResultActions read(UUID encounter, String token) throws Exception {
        return mvc.perform(get("/api/v1/encounters/" + encounter + "/clinical-note")
            .header(HttpHeaders.AUTHORIZATION, bearer(token)));
    }

    private static Map<String, Object> note() {
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("complaint", "Sentetik şikâyet");
        body.put("findings", "Sentetik bulgu");
        body.put("diagnosis", "Sentetik tanı");
        return body;
    }

    private String asPhysician() {
        return "SELECT hms_set_context('%s', NULL); ".formatted(physician.accountId());
    }

    private String completion() {
        return asPhysician() + ("UPDATE appointments SET status = 'COMPLETED' WHERE id = '%s'; "
            + "UPDATE encounters SET status = 'COMPLETED', completed_at = now() WHERE id = '%s'").formatted(appointmentId, encounterId);
    }

    @Test
    void noteIsPersistedWithTheRightPatientAndEncounter() throws Exception {
        read(encounterId, physicianToken).andExpect(status().isNotFound())
            .andExpect(jsonPath("$.code").value("CLINICAL_NOTE_NOT_FOUND"));

        save(encounterId, physicianToken, note()).andExpect(status().isOk())
            .andExpect(jsonPath("$.encounterId").value(encounterId.toString()))
            .andExpect(jsonPath("$.patientId").value(patientId.toString()))
            .andExpect(jsonPath("$.editable").value(true));

        read(encounterId, physicianToken).andExpect(status().isOk())
            .andExpect(jsonPath("$.complaint").value("Sentetik şikâyet"))
            .andExpect(jsonPath("$.findings").value("Sentetik bulgu"))
            .andExpect(jsonPath("$.diagnosis").value("Sentetik tanı"))
            .andExpect(jsonPath("$.icd10Code").doesNotExist())
            .andExpect(jsonPath("$.updatedAt").isNotEmpty());
    }

    @Test
    void noteIsEditableDuringTheExaminationAndReadOnlyAfterCompletion() throws Exception {
        save(encounterId, physicianToken, note()).andExpect(status().isOk());
        Map<String, Object> corrected = note();
        corrected.put("findings", "Düzeltilmiş bulgu");
        save(encounterId, physicianToken, corrected).andExpect(status().isOk())
            .andExpect(jsonPath("$.findings").value("Düzeltilmiş bulgu"));

        inTransaction(completion());

        save(encounterId, physicianToken, note()).andExpect(status().isConflict())
            .andExpect(jsonPath("$.code").value("RECORD_LOCKED"));
        read(encounterId, physicianToken).andExpect(status().isOk())
            .andExpect(jsonPath("$.editable").value(false))
            .andExpect(jsonPath("$.findings").value("Düzeltilmiş bulgu"));
        // Uygulama atlansa bile veritabanı tamamlanan muayenenin notunu kilitler.
        assertRejected(asPhysician() + "UPDATE clinical_notes SET findings = 'x' WHERE encounter_id = '" + encounterId + "'", "HC001");
        assertThat(database().admin().sql("SELECT count(*) FROM clinical_notes WHERE encounter_id = ?").param(encounterId)
            .query(Long.class).single()).isEqualTo(1L);
    }

    @Test
    void noteCannotBeAddedAfterCompletion() throws Exception {
        inTransaction(completion());

        save(encounterId, physicianToken, note()).andExpect(status().isConflict());
        assertRejected(asPhysician() + insertNote(encounterId, patientId), "HC001");
    }

    @Test
    void onlyTheAssignedPhysicianMayWriteAndOnlyPhysiciansMayRead() throws Exception {
        save(encounterId, physicianToken, note()).andExpect(status().isOk());
        Map<String, Object> foreign = note();
        foreign.put("diagnosis", "Başka hekimin tanısı");

        save(encounterId, login(otherPhysician), foreign).andExpect(status().isForbidden())
            .andExpect(jsonPath("$.code").value("ACCESS_DENIED"));
        save(encounterId, login(StaffRole.ADMINISTRATOR), foreign).andExpect(status().isForbidden());
        read(encounterId, login(otherPhysician)).andExpect(status().isOk())
            .andExpect(jsonPath("$.diagnosis").value("Sentetik tanı"));
        for (StaffRole role : new StaffRole[] {StaffRole.RECEPTIONIST, StaffRole.NURSE, StaffRole.PATIENT_CARE_ASSISTANT,
                StaffRole.LAB_TECHNICIAN, StaffRole.CLEANING_STAFF}) {
            String token = login(role);
            save(encounterId, token, foreign).andExpect(status().isForbidden());
            read(encounterId, token).andExpect(status().isForbidden());
        }
        mvc.perform(get("/api/v1/encounters/" + encounterId + "/clinical-note")).andExpect(status().isUnauthorized());
        assertRejected("SELECT hms_set_context('%s', NULL); ".formatted(otherPhysician.accountId())
            + "UPDATE clinical_notes SET findings = 'x' WHERE encounter_id = '" + encounterId + "'", "HC002");
        assertRejected("SELECT hms_set_context('%s', NULL); ".formatted(database().accountId(StaffRole.NURSE))
            + "UPDATE clinical_notes SET findings = 'x' WHERE encounter_id = '" + encounterId + "'", "HA403");
        assertRejected("UPDATE clinical_notes SET findings = 'x' WHERE encounter_id = '" + encounterId + "'", "HA401");
    }

    @Test
    void diagnosisCanComeFromTheIcd10Subset() throws Exception {
        mvc.perform(get("/api/v1/icd10-codes").header(HttpHeaders.AUTHORIZATION, bearer(physicianToken)))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$[?(@.code == 'I10')].title").value("Esansiyel (primer) hipertansiyon"));
        mvc.perform(get("/api/v1/icd10-codes").header(HttpHeaders.AUTHORIZATION, bearer(receptionistToken)))
            .andExpect(status().isForbidden());

        Map<String, Object> coded = note();
        coded.remove("diagnosis");
        coded.put("icd10Code", "I10");
        save(encounterId, physicianToken, coded).andExpect(status().isOk())
            .andExpect(jsonPath("$.icd10Code").value("I10"))
            .andExpect(jsonPath("$.diagnosis").value("Esansiyel (primer) hipertansiyon"));

        coded.put("icd10Code", "Z99.9");
        save(encounterId, physicianToken, coded).andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.errors[0].field").value("icd10Code"));
        assertRejected(asPhysician() + "UPDATE clinical_notes SET icd10_code = 'Z99.9' WHERE encounter_id = '" + encounterId + "'",
            "23503");
    }

    @Test
    void invalidNotesAndUnknownEncountersAreRejected() throws Exception {
        save(encounterId, physicianToken, Map.of()).andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.errors.length()").value(3));
        save(UUID.randomUUID(), physicianToken, note()).andExpect(status().isNotFound())
            .andExpect(jsonPath("$.code").value("ENCOUNTER_NOT_FOUND"));
        mvc.perform(get("/api/v1/encounters/not-a-uuid/clinical-note").header(HttpHeaders.AUTHORIZATION, bearer(physicianToken)))
            .andExpect(status().isBadRequest());
    }

    /** Not başka bir hastaya bağlanamaz veya taşınamaz (bileşik yabancı anahtar ve tetikleyici). */
    @Test
    void databaseKeepsTheNoteOnTheRightPatient() throws Exception {
        assertRejected(asPhysician() + insertNote(encounterId, UUID.randomUUID()), "23503");
        assertRejected(asPhysician() + insertNote(UUID.randomUUID(), patientId), "23503");
        save(encounterId, physicianToken, note()).andExpect(status().isOk());
        assertRejected(asPhysician() + "UPDATE clinical_notes SET patient_id = gen_random_uuid() WHERE encounter_id = '"
            + encounterId + "'", "HC001");
        assertRejected(asPhysician() + "UPDATE clinical_notes SET findings = repeat('x', 4001) WHERE encounter_id = '"
            + encounterId + "'", "HV001");
        assertRejected(asPhysician() + "DELETE FROM clinical_notes", "42501");
    }

    /** Muayene tamamlanırken gönderilen not, tamamlama kesinleşene kadar bekler ve ardından reddedilir. */
    @Test
    void noteRacingWithCompletionWaitsAndIsThenRejected() throws Exception {
        AuthenticatedStaff actor = signedIn(physician);
        ExecutorService pool = Executors.newSingleThreadExecutor();
        try (Connection completing = DriverManager.getConnection(database().jdbcUrl(), database().appUser(),
                database().appPassword());
             Statement statement = completing.createStatement()) {
            completing.setAutoCommit(false);
            statement.execute(completion());

            Future<?> saving = pool.submit(() -> service.save(encounterId,
                new ClinicalNoteInput("Sentetik", "Sentetik", "Sentetik", null), actor));
            assertThatThrownBy(() -> saving.get(700, TimeUnit.MILLISECONDS)).isInstanceOf(TimeoutException.class);
            completing.commit();

            assertThatThrownBy(() -> saving.get(10, TimeUnit.SECONDS)).hasCauseInstanceOf(RecordLockedException.class);
        } finally {
            pool.shutdownNow();
        }
        assertThat(database().admin().sql("SELECT count(*) FROM clinical_notes WHERE encounter_id = ?").param(encounterId)
            .query(Long.class).single()).isZero();
    }

    @Test
    void changesAndViewsAreAuditedWithoutMedicalContent() throws Exception {
        save(encounterId, physicianToken, note()).andExpect(status().isOk());
        Map<String, Object> corrected = note();
        corrected.put("findings", "Düzeltilmiş bulgu");
        save(encounterId, physicianToken, corrected).andExpect(status().isOk());
        read(encounterId, physicianToken).andExpect(status().isOk());

        assertThat(auditEventsSinceTestStart()).filteredOn(event -> "CLINICAL_NOTE".equals(event.entityType()))
            .extracting(AuditRow::action).containsExactly("RECORD_CREATE", "RECORD_UPDATE");
        assertThat(auditEventsSinceTestStart("RECORD_UPDATE"))
            .filteredOn(event -> "CLINICAL_NOTE".equals(event.entityType())).singleElement().satisfies(event -> {
                assertThat(event.entityId()).isEqualTo(encounterId);
                assertThat(event.actorId()).isEqualTo(physician.accountId());
                assertThat(event.details().get("fields").toString()).isEqualTo("[\"findings\"]");
                assertThat(event.details().get("patientId").asText()).isEqualTo(patientId.toString());
            });
        assertThat(auditEventsSinceTestStart("RECORD_VIEW")).singleElement().satisfies(event -> {
            assertThat(event.entityType()).isEqualTo("MEDICAL_RECORD");
            assertThat(event.details().get("section").asText()).isEqualTo("CLINICAL_NOTE");
        });
        assertThat(auditEventsSinceTestStart()).allSatisfy(event ->
            assertThat(event.details().toString()).doesNotContain("şikâyet").doesNotContain("bulgu").doesNotContain("tanı"));
    }

    /** US-15 (#108) önkoşul tablosunun kuralları: yalnızca atanmış doktor, doğru durum ve doğru randevu. */
    @Test
    void encounterTableEnforcesTheUs15Contract() throws Exception {
        UUID scheduled = bookViaApi(slot(11, 0));
        UUID cancelled = bookViaApi(slot(11, 15));
        inTransaction("SELECT hms_set_context('%s', NULL); UPDATE appointments SET status = 'CANCELLED' WHERE id = '%s'"
            .formatted(receptionist.accountId(), cancelled));

        assertRejected("SELECT hms_set_context('%s', NULL); ".formatted(otherPhysician.accountId()) + insertEncounter(scheduled), "HC002");
        assertRejected("SELECT hms_set_context('%s', NULL); ".formatted(receptionist.accountId()) + insertEncounter(scheduled), "HA403");
        assertRejected(asPhysician() + insertEncounter(cancelled), "HB005");
        assertRejected(asPhysician() + insertEncounter(appointmentId), "23505");
        assertRejected(asPhysician() + ("INSERT INTO encounters (appointment_id, patient_id, physician_id) "
            + "VALUES ('%s', gen_random_uuid(), '%s')").formatted(scheduled, physician.staffMemberId()), "23503");
        assertRejected(asPhysician() + "UPDATE encounters SET status = 'COMPLETED' WHERE id = '" + encounterId + "'", "23514");
        inTransaction(completion());
        assertRejected(asPhysician() + "UPDATE encounters SET status = 'IN_EXAMINATION', completed_at = NULL WHERE id = '"
            + encounterId + "'", "HB005");
    }

    @Test
    void completePatientDeletionRemovesEncountersAndNotes() throws Exception {
        save(encounterId, physicianToken, note()).andExpect(status().isOk());

        database().asAdministrator("PERFORM patient_delete(?, 'Sentetik silme nedeni')", patientId);

        assertThat(database().admin().sql("SELECT count(*) FROM encounters WHERE id = ?").param(encounterId)
            .query(Long.class).single()).isZero();
        assertThat(database().admin().sql("SELECT count(*) FROM clinical_notes WHERE encounter_id = ?").param(encounterId)
            .query(Long.class).single()).isZero();
        read(encounterId, physicianToken).andExpect(status().isNotFound());
    }

    private String insertEncounter(UUID appointment) {
        return "INSERT INTO encounters (appointment_id, patient_id, physician_id) VALUES ('%s', '%s', '%s')"
            .formatted(appointment, patientId, physician.staffMemberId());
    }

    private static String insertNote(UUID encounter, UUID patient) {
        return ("INSERT INTO clinical_notes (encounter_id, patient_id, complaint, findings, diagnosis) "
            + "VALUES ('%s', '%s', 'a', 'b', 'c')").formatted(encounter, patient);
    }

    private static void assertRejected(String statements, String state) {
        assertThatThrownBy(() -> inTransaction(statements)).isInstanceOfSatisfying(SQLException.class, failure ->
            assertThat(failure.getSQLState()).as(failure.getMessage()).isEqualTo(state));
    }
}
