package org.hmscommunity.appointments.application;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.Duration;
import java.time.Instant;
import java.util.Optional;
import java.util.UUID;
import org.hmscommunity.appointments.domain.Appointment;
import org.hmscommunity.appointments.domain.AppointmentStatus;
import org.hmscommunity.common.web.RequestValidationException;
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
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.EnumSource;

/** US-13 (#98): taşımada US-11 kuralları geçerlidir ve her hatada özgün randevu değişmeden kalır. */
class AppointmentRescheduleServiceTest {

    private static final AuthenticatedStaff RECEPTIONIST =
        new AuthenticatedStaff(UUID.randomUUID(), "test.receptionist", StaffRole.RECEPTIONIST, UUID.randomUUID());
    /** 1 Aralık 2026 Salı, İstanbul 10:00. */
    private static final Instant TEN = Instant.parse("2026-12-01T07:00:00Z");
    private static final Instant ELEVEN = Instant.parse("2026-12-01T08:00:00Z");
    private static final Duration SLOT = Duration.ofMinutes(15);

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
        appointment = book(TEN);
    }

    /** #305: taşınan randevu, hastanın başka doktordaki aktif randevusunun saatine gidemez; özgün randevu kalır. */
    @Test
    void movingOntoAnotherAppointmentOfThePatientIsRejected() {
        service.book(patientId, InMemoryAppointmentRepository.OTHER_CLINICIAN, ELEVEN, ELEVEN.plus(SLOT), RECEPTIONIST);

        assertThatThrownBy(() -> reschedule(ELEVEN))
            .isInstanceOfSatisfying(PatientAlreadyBookedException.class,
                ex -> assertThat(ex.code()).isEqualTo("PATIENT_ALREADY_BOOKED"));
        assertOriginalIntact();
    }

    private Appointment book(Instant start) {
        return service.book(patientId, InMemoryAppointmentRepository.CLINICIAN, start, start.plus(SLOT), RECEPTIONIST);
    }

    private Appointment reschedule(Instant start) {
        return service.reschedule(appointment.id(), start, start.plus(SLOT), RECEPTIONIST);
    }

    private void assertOriginalIntact() {
        assertThat(appointments.get(appointment.id())).isEqualTo(appointment);
    }

    @Test
    void movingKeepsTheIdentityAndReleasesTheOldSlot() {
        Appointment moved = reschedule(ELEVEN);

        assertThat(moved).isEqualTo(new Appointment(appointment.id(), patientId, InMemoryAppointmentRepository.CLINICIAN,
            ELEVEN, ELEVEN.plus(SLOT), AppointmentStatus.SCHEDULED));
        assertThat(book(TEN).startsAt()).isEqualTo(TEN);
        assertThatThrownBy(() -> book(ELEVEN)).isInstanceOf(SlotUnavailableException.class);
    }

    @Test
    void takenSlotIsRejected() {
        book(ELEVEN);

        assertThatThrownBy(() -> reschedule(ELEVEN)).isInstanceOf(SlotUnavailableException.class);
        assertOriginalIntact();
    }

    @Test
    void slotOfACancelledAppointmentCanBeUsed() {
        service.cancel(book(ELEVEN).id(), RECEPTIONIST);

        assertThat(reschedule(ELEVEN).startsAt()).isEqualTo(ELEVEN);
    }

    @ParameterizedTest(name = "{0} - {1}: {2}")
    @CsvSource({
        "2026-12-01T04:00:00Z, 2026-12-01T04:15:00Z, InPast",
        "2026-12-01T08:05:00Z, 2026-12-01T08:20:00Z, SlotAlignment",
        "2026-12-01T08:00:00Z, 2026-12-01T08:30:00Z, SlotDuration",
        "2026-12-01T09:00:00Z, 2026-12-01T09:15:00Z, OutsideWorkingHours",
        "2026-12-05T08:00:00Z, 2026-12-05T08:15:00Z, OutsideWorkingHours"})
    void invalidSlotsAreRejected(Instant start, Instant end, String code) {
        assertThatThrownBy(() -> service.reschedule(appointment.id(), start, end, RECEPTIONIST))
            .isInstanceOfSatisfying(RequestValidationException.class, ex ->
                assertThat(ex.violations()).extracting(v -> v.code()).containsExactly(code));
        assertOriginalIntact();
    }

    @ParameterizedTest
    @EnumSource(value = AppointmentStatus.class, names = {"IN_EXAMINATION", "COMPLETED", "CANCELLED"})
    void onlyScheduledAppointmentsCanBeMoved(AppointmentStatus status) {
        appointments.setStatus(appointment.id(), status);

        assertThatThrownBy(() -> reschedule(ELEVEN)).isInstanceOf(AppointmentStateException.class);
        assertThat(appointments.get(appointment.id()).startsAt()).isEqualTo(TEN);
    }

    @Test
    void movingToItsOwnSlotChangesNothing() {
        assertThat(reschedule(TEN)).isEqualTo(appointment);
    }

    @Test
    void unknownAppointmentIsNotFound() {
        assertThatThrownBy(() -> service.reschedule(UUID.randomUUID(), ELEVEN, ELEVEN.plus(SLOT), RECEPTIONIST))
            .isInstanceOf(AppointmentNotFoundException.class);
    }
}
