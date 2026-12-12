package org.hmscommunity.outpatient;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.Duration;
import java.time.Instant;
import java.util.Optional;
import java.util.UUID;
import org.hmscommunity.appointments.application.AppointmentNotFoundException;
import org.hmscommunity.appointments.domain.Appointment;
import org.hmscommunity.appointments.domain.AppointmentStatus;
import org.hmscommunity.common.web.RequestValidationException;
import org.hmscommunity.records.application.EncounterNotFoundException;
import org.hmscommunity.security.AuthenticatedStaff;
import org.hmscommunity.security.StaffRole;
import org.hmscommunity.testsupport.InMemoryAppointmentRepository;
import org.hmscommunity.testsupport.InMemoryEncounters;
import org.hmscommunity.testsupport.MutableClock;
import org.junit.jupiter.api.Test;
import org.springframework.security.access.AccessDeniedException;

/** US-15 (#108): muayene başlatma ve tamamlama iş kuralları. */
class EncounterServiceTest {

    private static final Instant NOW = Instant.parse("2026-12-10T09:00:00Z");
    private static final UUID PATIENT_ID = UUID.randomUUID();
    private static final UUID PHYSICIAN_ID = InMemoryAppointmentRepository.CLINICIAN;
    private static final UUID OTHER_PHYSICIAN_ID = UUID.randomUUID();
    private static final AuthenticatedStaff PHYSICIAN =
        new AuthenticatedStaff(UUID.randomUUID(), "test.physician", StaffRole.PHYSICIAN, UUID.randomUUID());
    private static final AuthenticatedStaff OTHER_PHYSICIAN =
        new AuthenticatedStaff(UUID.randomUUID(), "test.other", StaffRole.PHYSICIAN, UUID.randomUUID());
    private static final AuthenticatedStaff ADMINISTRATOR =
        new AuthenticatedStaff(UUID.randomUUID(), "test.admin", StaffRole.ADMINISTRATOR, UUID.randomUUID());

    private final InMemoryAppointmentRepository appointments = new InMemoryAppointmentRepository();
    private final InMemoryEncounters encounters = new InMemoryEncounters(appointments);
    private final MutableClock clock = new MutableClock(NOW);
    private final EncounterService service = new EncounterService(encounters, appointments,
        EncounterServiceTest::staffId, clock);

    private static Optional<UUID> staffId(UUID accountId) {
        if (accountId.equals(PHYSICIAN.accountId())) {
            return Optional.of(PHYSICIAN_ID);
        }
        return accountId.equals(OTHER_PHYSICIAN.accountId()) ? Optional.of(OTHER_PHYSICIAN_ID) : Optional.empty();
    }

    private Appointment scheduledAppointment() {
        return appointments.insert(new Appointment(UUID.randomUUID(), PATIENT_ID, PHYSICIAN_ID,
            Instant.parse("2026-12-10T10:00:00Z"), Instant.parse("2026-12-10T10:15:00Z"),
            AppointmentStatus.SCHEDULED), PHYSICIAN);
    }

    @Test
    void startMovesScheduledAppointmentToInExaminationAndCreatesEncounter() {
        Appointment appointment = scheduledAppointment();

        Encounter started = service.start(appointment.id(), PHYSICIAN);

        assertThat(started.appointmentId()).isEqualTo(appointment.id());
        assertThat(started.patientId()).isEqualTo(PATIENT_ID);
        assertThat(started.physicianId()).isEqualTo(PHYSICIAN_ID);
        assertThat(started.status()).isEqualTo(EncounterStatus.IN_EXAMINATION);
        assertThat(started.startedAt()).isEqualTo(NOW);
        assertThat(started.completedAt()).isNull();
        assertThat(appointments.get(appointment.id()).status()).isEqualTo(AppointmentStatus.IN_EXAMINATION);
    }

    @Test
    void onlyAssignedPhysicianMayStartOrCompleteExamination() {
        Appointment appointment = scheduledAppointment();
        for (AuthenticatedStaff other : new AuthenticatedStaff[] {OTHER_PHYSICIAN, ADMINISTRATOR}) {
            assertThatThrownBy(() -> service.start(appointment.id(), other))
                .isInstanceOf(AccessDeniedException.class);
        }

        Encounter started = service.start(appointment.id(), PHYSICIAN);
        for (AuthenticatedStaff other : new AuthenticatedStaff[] {OTHER_PHYSICIAN, ADMINISTRATOR}) {
            assertThatThrownBy(() -> service.complete(started.id(), EncounterStatus.COMPLETED, other))
                .isInstanceOf(AccessDeniedException.class);
        }
    }

    @Test
    void cancelledAndCompletedAndActiveAppointmentsCannotStartExamination() {
        Appointment cancelled = scheduledAppointment();
        appointments.cancel(cancelled.id(), PHYSICIAN);
        assertThatThrownBy(() -> service.start(cancelled.id(), PHYSICIAN))
            .isInstanceOfSatisfying(EncounterStateException.class,
                ex -> assertThat(ex.code()).isEqualTo("ENCOUNTER_STATE_CONFLICT"));

        Appointment active = appointments.insert(new Appointment(UUID.randomUUID(), PATIENT_ID, PHYSICIAN_ID,
            Instant.parse("2026-12-10T11:00:00Z"), Instant.parse("2026-12-10T11:15:00Z"),
            AppointmentStatus.SCHEDULED), PHYSICIAN);
        service.start(active.id(), PHYSICIAN);
        assertThatThrownBy(() -> service.start(active.id(), PHYSICIAN))
            .isInstanceOfSatisfying(EncounterStateException.class,
                ex -> assertThat(ex.code()).isEqualTo("ENCOUNTER_STATE_CONFLICT"));
    }

    @Test
    void missingAppointmentThrowsAppointmentNotFound() {
        assertThatThrownBy(() -> service.start(UUID.randomUUID(), PHYSICIAN))
            .isInstanceOf(AppointmentNotFoundException.class);
    }

    @Test
    void completeMovesEncounterAndAppointmentToCompleted() {
        Appointment appointment = scheduledAppointment();
        Encounter started = service.start(appointment.id(), PHYSICIAN);
        Instant completedAt = NOW.plusSeconds(600);
        clock.advance(Duration.ofSeconds(600));

        Encounter completed = service.complete(started.id(), EncounterStatus.COMPLETED, PHYSICIAN);

        assertThat(completed.status()).isEqualTo(EncounterStatus.COMPLETED);
        assertThat(completed.completedAt()).isEqualTo(completedAt);
        assertThat(appointments.get(appointment.id()).status()).isEqualTo(AppointmentStatus.COMPLETED);
        assertThat(encounters.find(started.id()).orElseThrow().active()).isFalse();
    }

    @Test
    void alreadyCompletedEncounterCannotCompleteAgain() {
        Appointment appointment = scheduledAppointment();
        Encounter started = service.start(appointment.id(), PHYSICIAN);
        service.complete(started.id(), EncounterStatus.COMPLETED, PHYSICIAN);

        assertThatThrownBy(() -> service.complete(started.id(), EncounterStatus.COMPLETED, PHYSICIAN))
            .isInstanceOfSatisfying(EncounterStateException.class,
                ex -> assertThat(ex.code()).isEqualTo("ENCOUNTER_STATE_CONFLICT"));
    }

    @Test
    void completeRejectsNonCompletedStatus() {
        Appointment appointment = scheduledAppointment();
        Encounter started = service.start(appointment.id(), PHYSICIAN);

        assertThatThrownBy(() -> service.complete(started.id(), EncounterStatus.IN_EXAMINATION, PHYSICIAN))
            .isInstanceOf(RequestValidationException.class);
    }

    @Test
    void missingEncounterThrowsEncounterNotFound() {
        assertThatThrownBy(() -> service.complete(UUID.randomUUID(), EncounterStatus.COMPLETED, PHYSICIAN))
            .isInstanceOf(EncounterNotFoundException.class);
    }
}
