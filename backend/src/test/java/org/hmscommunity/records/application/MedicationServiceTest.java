package org.hmscommunity.records.application;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;
import org.hmscommunity.common.web.ConcurrentUpdateException;
import org.hmscommunity.common.web.RequestValidationException;
import org.hmscommunity.patients.application.PatientNotFoundException;
import org.hmscommunity.patients.domain.Patient;
import org.hmscommunity.records.domain.Medication;
import org.hmscommunity.security.AuthenticatedStaff;
import org.hmscommunity.security.StaffRole;
import org.hmscommunity.security.audit.AuditService;
import org.hmscommunity.testsupport.InMemoryAppointmentRepository;
import org.hmscommunity.testsupport.InMemoryMedications;
import org.hmscommunity.testsupport.InMemoryPatientRepository;
import org.hmscommunity.testsupport.MutableClock;
import org.hmscommunity.testsupport.RecordingAuditEventStore;
import org.hmscommunity.testsupport.SyntheticPatients;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

/** US-17.3 (#133): ilaç geçmişi kuralları. */
class MedicationServiceTest {

    private static final AuthenticatedStaff PHYSICIAN =
        new AuthenticatedStaff(UUID.randomUUID(), "test.physician", StaffRole.PHYSICIAN, UUID.randomUUID());
    /** UTC 30 Kasım 21:30 = İstanbul 1 Aralık 00:30. */
    private static final LocalDate TODAY = LocalDate.of(2026, 12, 1);

    private final MutableClock clock = new MutableClock(Instant.parse("2026-11-30T21:30:00Z"));
    private final InMemoryPatientRepository patients = new InMemoryPatientRepository();
    private final InMemoryMedications repository = new InMemoryMedications();
    private final RecordingAuditEventStore auditStore = new RecordingAuditEventStore();
    private final MedicationService service = new MedicationService(repository, patients,
        () -> InMemoryAppointmentRepository.ZONE, new AuditService(auditStore, clock), clock);
    private UUID patientId;

    @BeforeEach
    void registerPatient() {
        patientId = patients.insert(Patient.create(UUID.randomUUID(), SyntheticPatients.NATIONAL_ID,
            SyntheticPatients.mildDetails()), PHYSICIAN).id();
    }

    private static MedicationInput input(String name, LocalDate start, LocalDate end) {
        return new MedicationInput(name, null, start, end, null, null);
    }

    private List<String> violations(MedicationInput input) {
        RequestValidationException[] captured = new RequestValidationException[1];
        assertThatThrownBy(() -> service.add(patientId, input, PHYSICIAN))
            .isInstanceOfSatisfying(RequestValidationException.class, ex -> captured[0] = ex);
        assertThat(repository.findByPatient(patientId)).isEmpty();
        return captured[0].violations().stream().map(v -> v.field() + " " + v.code()).toList();
    }

    @Test
    void currentMedicationsComeFirstThenPastOnesNewestFirst() {
        service.add(patientId, input("Eski", TODAY.minusYears(2), TODAY.minusYears(1)), PHYSICIAN);
        service.add(patientId, input("Dün biten", TODAY.minusDays(9), TODAY.minusDays(1)), PHYSICIAN);
        service.add(patientId, input("Süren", TODAY.minusYears(3), null), PHYSICIAN);
        service.add(patientId, input("Bugün biten", TODAY.minusDays(5), TODAY), PHYSICIAN);

        List<Medication> listed = service.list(patientId, PHYSICIAN);

        assertThat(listed).extracting(Medication::name).containsExactly("Bugün biten", "Süren", "Dün biten", "Eski");
        assertThat(listed).extracting(m -> m.isCurrent(service.today())).containsExactly(true, true, false, false);
        assertThat(auditStore.events()).singleElement().satisfies(event ->
            assertThat(event.details()).containsEntry("section", "MEDICATIONS"));
    }

    @Test
    void todayIsTheHospitalDate() {
        assertThat(service.today()).isEqualTo(TODAY);
        assertThat(service.add(patientId, input("Bugün başlayan", TODAY, null), PHYSICIAN).startDate()).isEqualTo(TODAY);
    }

    @Test
    void invalidMedicationsAreRejected() {
        assertThat(violations(new MedicationInput(" ", "x".repeat(201), null, null, "x".repeat(1001), null)))
            .containsExactlyInAnyOrder("name NotBlank", "dosage Size", "notes Size", "startDate NotNull");
        assertThat(violations(input("Sentetik", TODAY.plusDays(1), null))).containsExactly("startDate PastOrPresent");
        assertThat(violations(input("Sentetik", LocalDate.of(1899, 12, 31), null))).containsExactly("startDate Min");
        assertThat(violations(input("Sentetik", TODAY, TODAY.minusDays(1)))).containsExactly("endDate BeforeStart");
        assertThat(violations(input("Sentetik", TODAY, TODAY.plusYears(10).plusDays(1)))).containsExactly("endDate Max");
        assertThat(violations(input("Sentetik", TODAY, LocalDate.MAX))).containsExactly("endDate Max");
    }

    @Test
    void endDateCanBeEnteredLater() {
        Medication added = service.add(patientId, input("Sentetik", TODAY.minusDays(10), null), PHYSICIAN);

        Medication ended = service.update(patientId, added.id(),
            new MedicationInput("Sentetik", "1x1", TODAY.minusDays(10), TODAY.minusDays(1), null, added.version()), PHYSICIAN);

        assertThat(ended.isCurrent(TODAY)).isFalse();
        assertThat(ended.version()).isEqualTo(added.version() + 1);
        assertThat(service.list(patientId, PHYSICIAN)).containsExactly(ended);
    }

    @Test
    void updatesNeedTheCurrentVersionAndTheRightPatient() {
        Medication added = service.add(patientId, input("Sentetik", TODAY, null), PHYSICIAN);
        MedicationInput stale = new MedicationInput("Değişti", null, TODAY, null, null, 7L);

        assertThatThrownBy(() -> service.update(patientId, added.id(), input("Değişti", TODAY, null), PHYSICIAN))
            .isInstanceOf(RequestValidationException.class);
        assertThatThrownBy(() -> service.update(patientId, added.id(), stale, PHYSICIAN))
            .isInstanceOf(ConcurrentUpdateException.class);
        assertThatThrownBy(() -> service.update(UUID.randomUUID(), added.id(), stale, PHYSICIAN))
            .isInstanceOf(MedicationNotFoundException.class);
        assertThat(service.list(patientId, PHYSICIAN)).containsExactly(added);
    }

    @Test
    void unknownPatientIsNotFound() {
        assertThatThrownBy(() -> service.list(UUID.randomUUID(), PHYSICIAN)).isInstanceOf(PatientNotFoundException.class);
        assertThatThrownBy(() -> service.add(UUID.randomUUID(), input("Sentetik", TODAY, null), PHYSICIAN))
            .isInstanceOf(PatientNotFoundException.class);
        assertThat(auditStore.events()).isEmpty();
    }
}
