package org.hmscommunity.appointments.application;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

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

/** US-12 (#176): randevu iptali kuralları. */
class AppointmentCancellationServiceTest {

    private static final AuthenticatedStaff RECEPTIONIST =
        new AuthenticatedStaff(UUID.randomUUID(), "test.receptionist", StaffRole.RECEPTIONIST, UUID.randomUUID());
    private static final Instant TEN = Instant.parse("2026-12-01T07:00:00Z");

    private final InMemoryAppointmentRepository appointments = new InMemoryAppointmentRepository();
    private final InMemoryPatientRepository patients = new InMemoryPatientRepository();
    private final MutableClock clock = new MutableClock(Instant.parse("2026-12-01T05:00:00Z"));
    private final AppointmentService service = new AppointmentService(appointments, patients, account -> Optional.empty(),
        new AuditService(new RecordingAuditEventStore(), clock), clock);
    private UUID patientId;
    private Appointment appointment;

    @BeforeEach
    void bookAppointment() {
        patientId = patients.insert(Patient.create(UUID.randomUUID(), SyntheticPatients.NATIONAL_ID,
            SyntheticPatients.mildDetails()), RECEPTIONIST).id();
        appointment = book();
    }

    private Appointment book() {
        return service.book(patientId, InMemoryAppointmentRepository.CLINICIAN, TEN, TEN.plusSeconds(900), RECEPTIONIST);
    }

    @Test
    void cancellingReleasesTheSlot() {
        assertThat(service.cancel(appointment.id(), RECEPTIONIST).status()).isEqualTo(AppointmentStatus.CANCELLED);

        Appointment rebooked = book();
        assertThat(rebooked.id()).isNotEqualTo(appointment.id());
        assertThat(appointments.get(appointment.id()).status()).isEqualTo(AppointmentStatus.CANCELLED);
    }

    @Test
    void cancellingWaitingAppointmentReleasesTheSlot() {
        appointments.setStatus(appointment.id(), AppointmentStatus.WAITING);
        assertThat(service.cancel(appointment.id(), RECEPTIONIST).status()).isEqualTo(AppointmentStatus.CANCELLED);

        Appointment rebooked = book();
        assertThat(rebooked.id()).isNotEqualTo(appointment.id());
        assertThat(appointments.get(appointment.id()).status()).isEqualTo(AppointmentStatus.CANCELLED);
    }

    @ParameterizedTest
    @EnumSource(value = AppointmentStatus.class, names = {"IN_EXAMINATION", "COMPLETED", "CANCELLED", "NO_SHOW"})
    void onlyScheduledOrWaitingAppointmentsCanBeCancelled(AppointmentStatus status) {
        appointments.setStatus(appointment.id(), status);

        assertThatThrownBy(() -> service.cancel(appointment.id(), RECEPTIONIST))
            .isInstanceOfSatisfying(AppointmentStateException.class, ex ->
                assertThat(ex.code()).isEqualTo("APPOINTMENT_STATE_CONFLICT"));
        assertThat(appointments.get(appointment.id()).status()).isEqualTo(status);
    }

    /** US-16 (#112, FR-16.4): muayeneden önce ayrılan hastanın randevusu iptal edilir ve slot yeniden alınır. */
    @Test
    void waitingAppointmentIsCancelledAndReleasesTheSlot() {
        appointments.setStatus(appointment.id(), AppointmentStatus.WAITING);

        assertThat(service.cancel(appointment.id(), RECEPTIONIST).status()).isEqualTo(AppointmentStatus.CANCELLED);
        assertThat(book().id()).isNotEqualTo(appointment.id());
    }

    /** Bekleyen randevu iptal edilebilir ama taşınamaz; gelinmeyen randevu için önce geliş kaydedilir. */
    @Test
    void cancellingWaitingChangesNoOtherRule() {
        appointments.setStatus(appointment.id(), AppointmentStatus.WAITING);
        assertThatThrownBy(() -> service.reschedule(appointment.id(), TEN.plusSeconds(3600), TEN.plusSeconds(4500), RECEPTIONIST))
            .isInstanceOf(AppointmentStateException.class);
        assertThatThrownBy(() -> service.markNoShow(appointment.id(), RECEPTIONIST)).isInstanceOf(AppointmentStateException.class);

        appointments.setStatus(appointment.id(), AppointmentStatus.NO_SHOW);
        assertThatThrownBy(() -> service.cancel(appointment.id(), RECEPTIONIST)).isInstanceOf(AppointmentStateException.class);
        assertThat(appointments.get(appointment.id()).status()).isEqualTo(AppointmentStatus.NO_SHOW);
    }

    @Test
    void unknownAppointmentIsNotFound() {
        assertThatThrownBy(() -> service.cancel(UUID.randomUUID(), RECEPTIONIST))
            .isInstanceOf(AppointmentNotFoundException.class);
    }
}
