package org.hmscommunity.appointments.application;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.assertj.core.api.Assertions.tuple;

import java.time.Instant;
import java.time.LocalDate;
import java.util.Optional;
import java.util.UUID;
import org.hmscommunity.appointments.domain.AppointmentStatus;
import org.hmscommunity.common.web.RequestValidationException;
import org.hmscommunity.patients.domain.Patient;
import org.hmscommunity.security.AuthenticatedStaff;
import org.hmscommunity.security.StaffRole;
import org.hmscommunity.security.audit.AuditAction;
import org.hmscommunity.security.audit.AuditService;
import org.hmscommunity.testsupport.InMemoryAppointmentRepository;
import org.hmscommunity.testsupport.InMemoryPatientRepository;
import org.hmscommunity.testsupport.MutableClock;
import org.hmscommunity.testsupport.RecordingAuditEventStore;
import org.hmscommunity.testsupport.SyntheticPatients;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.security.access.AccessDeniedException;

/** US-14 (#103): hekimin günlük programı ve erişim kuralları. */
class DailyScheduleServiceTest {

    private static final UUID CLINICIAN = InMemoryAppointmentRepository.CLINICIAN;
    private static final AuthenticatedStaff PHYSICIAN =
        new AuthenticatedStaff(UUID.randomUUID(), "test.physician", StaffRole.PHYSICIAN, UUID.randomUUID());
    private static final AuthenticatedStaff RECEPTIONIST =
        new AuthenticatedStaff(UUID.randomUUID(), "test.receptionist", StaffRole.RECEPTIONIST, UUID.randomUUID());
    private static final LocalDate TODAY = LocalDate.of(2026, 12, 1);

    /** İstanbul'da 1 Aralık 00:30, UTC'de hâlâ 30 Kasım: "bugün" hastane saatine göre belirlenmelidir. */
    private final MutableClock clock = new MutableClock(Instant.parse("2026-11-30T21:30:00Z"));
    private final InMemoryAppointmentRepository appointments = new InMemoryAppointmentRepository();
    private final InMemoryPatientRepository patients = new InMemoryPatientRepository();
    private final RecordingAuditEventStore auditStore = new RecordingAuditEventStore();
    private final AppointmentService service = new AppointmentService(appointments, patients,
        account -> account.equals(PHYSICIAN.accountId()) ? Optional.of(CLINICIAN) : Optional.empty(),
        new AuditService(auditStore, clock), clock);
    private UUID patientId;

    @BeforeEach
    void registerPatient() {
        patientId = patients.insert(Patient.create(UUID.randomUUID(), SyntheticPatients.NATIONAL_ID,
            SyntheticPatients.mildDetails()), RECEPTIONIST).id();
    }

    private UUID book(String start) {
        Instant at = Instant.parse(start);
        return service.book(patientId, CLINICIAN, at, at.plusSeconds(900), RECEPTIONIST).id();
    }

    @Test
    void physicianSeesOwnAppointmentsOfTodayOrderedByTimeWithStatus() {
        UUID later = book("2026-12-01T12:00:00Z");
        UUID earlier = book("2026-12-01T06:00:00Z");
        book("2026-12-02T06:00:00Z");
        service.cancel(later, RECEPTIONIST);

        assertThat(service.dailySchedule(null, null, false, PHYSICIAN))
            .extracting(item -> item.appointment().id(), item -> item.appointment().status(), ScheduledAppointment::patientName)
            .containsExactly(
                tuple(earlier, AppointmentStatus.SCHEDULED, "Deneme Hastaoğlu"),
                tuple(later, AppointmentStatus.CANCELLED, "Deneme Hastaoğlu"));
        assertThat(service.dailySchedule(CLINICIAN, TODAY.plusDays(1), false, PHYSICIAN)).hasSize(1);
        assertThat(service.dailySchedule(CLINICIAN, TODAY.plusDays(5), false, PHYSICIAN)).isEmpty();
    }

    @Test
    void physicianCannotSeeAnotherPhysiciansSchedule() {
        assertThatThrownBy(() -> service.dailySchedule(UUID.randomUUID(), TODAY, false, PHYSICIAN))
            .isInstanceOf(AccessDeniedException.class);
        assertThat(auditStore.events()).isEmpty();
    }

    @Test
    void accountWithoutAPhysicianRecordHasNoOwnSchedule() {
        AuthenticatedStaff unlinked =
            new AuthenticatedStaff(UUID.randomUUID(), "test.unlinked", StaffRole.PHYSICIAN, UUID.randomUUID());

        assertThatThrownBy(() -> service.dailySchedule(null, null, false, unlinked)).isInstanceOf(AccessDeniedException.class);
    }

    @Test
    void receptionistMustChooseThePhysician() {
        UUID id = book("2026-12-01T06:00:00Z");

        assertThat(service.dailySchedule(CLINICIAN, TODAY, true, RECEPTIONIST))
            .extracting(item -> item.appointment().id()).containsExactly(id);
        assertThatThrownBy(() -> service.dailySchedule(null, TODAY, true, RECEPTIONIST))
            .isInstanceOf(RequestValidationException.class);
    }

    @Test
    void everyListedPatientIsAuditedOnce() {
        book("2026-12-01T06:00:00Z");
        book("2026-12-01T06:15:00Z");

        service.dailySchedule(null, null, false, PHYSICIAN);

        assertThat(auditStore.events(AuditAction.VIEW)).singleElement().satisfies(event -> {
            assertThat(event.resourceId()).isEqualTo(patientId);
            assertThat(event.details()).containsEntry("accessChannel", "SCHEDULE");
        });
    }
}
