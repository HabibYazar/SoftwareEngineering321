package org.hmscommunity.records.application;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.hmscommunity.outpatient.Encounter;
import org.hmscommunity.outpatient.EncounterStatus;
import org.hmscommunity.patients.application.PatientNotFoundException;
import org.hmscommunity.patients.domain.Patient;
import org.hmscommunity.records.domain.ClinicalNote;
import org.hmscommunity.security.AuthenticatedStaff;
import org.hmscommunity.security.StaffRole;
import org.hmscommunity.security.audit.AuditAction;
import org.hmscommunity.security.audit.AuditResourceType;
import org.hmscommunity.security.audit.AuditService;
import org.hmscommunity.testsupport.InMemoryClinicalNotes;
import org.hmscommunity.testsupport.InMemoryEncounters;
import org.hmscommunity.testsupport.InMemoryExaminationHistoryRepository;
import org.hmscommunity.testsupport.InMemoryPatientRepository;
import org.hmscommunity.testsupport.MutableClock;
import org.hmscommunity.testsupport.RecordingAuditEventStore;
import org.hmscommunity.testsupport.SyntheticPatients;
import org.junit.jupiter.api.Test;

/** US-18 (#141): hastanın geçmiş muayenelerini en yeniden eskiye listeleme kuralları. */
class ExaminationHistoryServiceTest {

    private static final Instant NOW = Instant.parse("2026-12-10T12:00:00Z");
    private static final UUID PHYSICIAN_ID = UUID.randomUUID();
    private static final AuthenticatedStaff PHYSICIAN =
        new AuthenticatedStaff(UUID.randomUUID(), "test.physician", StaffRole.PHYSICIAN, UUID.randomUUID());

    private final InMemoryEncounters encounters = new InMemoryEncounters();
    private final InMemoryClinicalNotes notes = new InMemoryClinicalNotes();
    private final InMemoryExaminationHistoryRepository historyRepo =
        new InMemoryExaminationHistoryRepository(encounters, notes);
    private final InMemoryPatientRepository patients = new InMemoryPatientRepository();
    private final RecordingAuditEventStore auditStore = new RecordingAuditEventStore();
    private final ExaminationHistoryService service = new ExaminationHistoryService(historyRepo, patients,
        new AuditService(auditStore, new MutableClock(NOW)));

    private UUID registerPatient() {
        Patient patient = Patient.create(UUID.randomUUID(), SyntheticPatients.uniqueNationalId(),
            SyntheticPatients.mildDetails());
        patients.insert(patient, PHYSICIAN);
        return patient.id();
    }

    @Test
    void listsExaminationsNewestFirstWithDiagnosisAndIcd10() {
        UUID patientId = registerPatient();
        Encounter older = encounters.start(UUID.randomUUID(), patientId, PHYSICIAN_ID,
            Instant.parse("2026-12-01T09:00:00Z"), PHYSICIAN);
        notes.save(new ClinicalNote(older.id(), patientId, "Öksürük", "Bulgu", "Akut bronşit", "J20", null),
            PHYSICIAN);
        encounters.complete(older.id(), Instant.parse("2026-12-01T09:15:00Z"), PHYSICIAN);

        Encounter newer = encounters.start(UUID.randomUUID(), patientId, PHYSICIAN_ID,
            Instant.parse("2026-12-10T09:00:00Z"), PHYSICIAN);

        List<ExaminationSummary> result = service.list(patientId, PHYSICIAN);

        assertThat(result).hasSize(2);
        assertThat(result.get(0).encounterId()).isEqualTo(newer.id());
        assertThat(result.get(0).status()).isEqualTo(EncounterStatus.IN_EXAMINATION);
        assertThat(result.get(0).hasClinicalNote()).isFalse();
        assertThat(result.get(0).diagnosis()).isNull();

        assertThat(result.get(1).encounterId()).isEqualTo(older.id());
        assertThat(result.get(1).status()).isEqualTo(EncounterStatus.COMPLETED);
        assertThat(result.get(1).hasClinicalNote()).isTrue();
        assertThat(result.get(1).diagnosis()).isEqualTo("Akut bronşit");
        assertThat(result.get(1).icd10Code()).isEqualTo("J20");
    }

    @Test
    void missingPatientThrowsPatientNotFound() {
        assertThatThrownBy(() -> service.list(UUID.randomUUID(), PHYSICIAN))
            .isInstanceOf(PatientNotFoundException.class);
        assertThat(auditStore.events()).isEmpty();
    }

    @Test
    void everyHistoryViewIsAuditedAsExaminations() {
        UUID patientId = registerPatient();

        service.list(patientId, PHYSICIAN);

        assertThat(auditStore.events()).singleElement().satisfies(event -> {
            assertThat(event.action()).isEqualTo(AuditAction.VIEW);
            assertThat(event.resourceType()).isEqualTo(AuditResourceType.MEDICAL_RECORD);
            assertThat(event.resourceId()).isEqualTo(patientId);
            assertThat(event.details()).containsEntry("section", "EXAMINATIONS");
        });
    }
}
