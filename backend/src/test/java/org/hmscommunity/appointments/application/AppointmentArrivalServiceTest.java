package org.hmscommunity.appointments.application;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.Duration;
import java.time.Instant;
import java.util.Optional;
import java.util.UUID;
import org.hmscommunity.appointments.domain.Appointment;
import org.hmscommunity.appointments.domain.AppointmentStatus;
import org.hmscommunity.patients.domain.Patient;
import org.hmscommunity.security.AuthenticatedStaff;
import org.hmscommunity.security.StaffRole;
import org.hmscommunity.security.audit.AuditService;
import org.hmscommunity.testsupport.InMemoryAppointmentRepository;
import org.hmscommunity.testsupport.InMemoryPatientRepository;
import org.hmscommunity.testsupport.MutableClock;
import org.hmscommunity.testsupport.RecordingAuditEventStore;
import org.hmscommunity.testsupport.SyntheticPatients;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;

/** US-16 (#112, #361): arrival (WAITING) and No-Show rules. */
class AppointmentArrivalServiceTest {

    private static final AuthenticatedStaff RECEPTIONIST =
        new AuthenticatedStaff(UUID.randomUUID(), "test.receptionist", StaffRole.RECEPTIONIST, UUID.randomUUID());
    /** 10:00 in Istanbul on 1 December 2026. */
    private static final Instant TEN = Instant.parse("2026-12-01T07:00:00Z");

    private final InMemoryAppointmentRepository appointments = new InMemoryAppointmentRepository();
    private final InMemoryPatientRepository patients = new InMemoryPatientRepository();
    private final MutableClock clock = new MutableClock(Instant.parse("2026-12-01T05:00:00Z"));
    private final AppointmentService service = new AppointmentService(appointments, patients, account -> Optional.empty(),
        new AuditService(new RecordingAuditEventStore(), clock), clock);
    private Appointment appointment;

    @BeforeEach
    void bookAppointment() {
        UUID patientId = patients.insert(Patient.create(UUID.randomUUID(), SyntheticPatients.NATIONAL_ID,
            SyntheticPatients.mildDetails()), RECEPTIONIST).id();
        appointment = service.book(patientId, InMemoryAppointmentRepository.CLINICIAN, TEN, TEN.plusSeconds(900), RECEPTIONIST);
    }

    private void assertConflict(Runnable operation, AppointmentStatus unchanged) {
        assertThatThrownBy(operation::run).isInstanceOfSatisfying(AppointmentStateException.class, ex ->
            assertThat(ex.code()).isEqualTo("APPOINTMENT_STATE_CONFLICT"));
        assertThat(appointments.get(appointment.id()).status()).isEqualTo(unchanged);
    }

    @Test
    void noShowIsRejectedBeforeTheStartTimeAndAcceptedAfterIt() {
        assertConflict(() -> service.markNoShow(appointment.id(), RECEPTIONIST), AppointmentStatus.SCHEDULED);
        clock.advance(Duration.ofHours(2));
        assertThat(service.markNoShow(appointment.id(), RECEPTIONIST).status()).isEqualTo(AppointmentStatus.NO_SHOW);
    }

    @ParameterizedTest
    @EnumSource(value = AppointmentStatus.class, names = "SCHEDULED", mode = EnumSource.Mode.EXCLUDE)
    void onlyAScheduledAppointmentBecomesNoShow(AppointmentStatus status) {
        clock.advance(Duration.ofHours(3));
        appointments.setStatus(appointment.id(), status);
        assertConflict(() -> service.markNoShow(appointment.id(), RECEPTIONIST), status);
    }

    @Test
    void checkInOnTheDayMakesTheAppointmentWaitingEvenBeforeItsTime() {
        assertThat(service.checkIn(appointment.id(), RECEPTIONIST).status()).isEqualTo(AppointmentStatus.WAITING);
    }

    @Test
    void aNoShowPatientWhoComesLateTheSameDayIsCheckedIn() {
        clock.advance(Duration.ofHours(3));
        service.markNoShow(appointment.id(), RECEPTIONIST);
        assertThat(service.checkIn(appointment.id(), RECEPTIONIST).status()).isEqualTo(AppointmentStatus.WAITING);
    }

    @Test
    void checkInIsOnlyPossibleOnTheDayOfTheAppointment() {
        clock.advance(Duration.ofHours(3));
        service.markNoShow(appointment.id(), RECEPTIONIST);
        // 21:00 UTC is already the next day in Istanbul.
        clock.advance(Duration.ofHours(14));
        assertConflict(() -> service.checkIn(appointment.id(), RECEPTIONIST), AppointmentStatus.NO_SHOW);
    }

    @Test
    void checkInOnAnEarlierDayIsRejected() {
        MutableClock dayBefore = new MutableClock(Instant.parse("2026-11-30T09:00:00Z"));
        AppointmentService early = new AppointmentService(appointments, patients, account -> Optional.empty(),
            new AuditService(new RecordingAuditEventStore(), dayBefore), dayBefore);
        assertConflict(() -> early.checkIn(appointment.id(), RECEPTIONIST), AppointmentStatus.SCHEDULED);
    }

    @ParameterizedTest
    @EnumSource(value = AppointmentStatus.class, names = {"WAITING", "IN_EXAMINATION", "COMPLETED", "CANCELLED"})
    void checkInNeedsAScheduledOrNoShowAppointment(AppointmentStatus status) {
        appointments.setStatus(appointment.id(), status);
        assertConflict(() -> service.checkIn(appointment.id(), RECEPTIONIST), status);
    }

    @Test
    void unknownAppointmentsAreNotFound() {
        assertThatThrownBy(() -> service.checkIn(UUID.randomUUID(), RECEPTIONIST)).isInstanceOf(AppointmentNotFoundException.class);
        assertThatThrownBy(() -> service.markNoShow(UUID.randomUUID(), RECEPTIONIST)).isInstanceOf(AppointmentNotFoundException.class);
    }
}
