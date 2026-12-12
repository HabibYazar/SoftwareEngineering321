package org.hmscommunity.outpatient;

import java.time.Clock;
import java.util.List;
import java.util.UUID;
import org.hmscommunity.appointments.application.AppointmentNotFoundException;
import org.hmscommunity.appointments.application.AppointmentRepository;
import org.hmscommunity.appointments.domain.Appointment;
import org.hmscommunity.appointments.domain.AppointmentStatus;
import org.hmscommunity.common.web.FieldViolation;
import org.hmscommunity.common.web.RequestValidationException;
import org.hmscommunity.records.application.EncounterNotFoundException;
import org.hmscommunity.security.AuthenticatedStaff;
import org.hmscommunity.staff.PhysicianIdentity;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * US-15 (#108): muayene başlatma ve tamamlama iş kuralları.
 *
 * <p>Yalnızca randevunun kendi hekimi muayeneyi başlatabilir ve tamamlayabilir. Randevu ile muayene
 * durumları aynı veritabanı işleminde güncellenir (V8, V13).
 */
@Service
@Transactional
public class EncounterService {

    private final EncounterRepository encounters;
    private final AppointmentRepository appointments;
    private final PhysicianIdentity physicians;
    private final Clock clock;

    public EncounterService(EncounterRepository encounters, AppointmentRepository appointments,
            PhysicianIdentity physicians, Clock clock) {
        this.encounters = encounters;
        this.appointments = appointments;
        this.physicians = physicians;
        this.clock = clock;
    }

    /** Randevuyu {@code IN_EXAMINATION} durumuna geçirir ve muayene kaydını açar. */
    public Encounter start(UUID appointmentId, AuthenticatedStaff actor) {
        Appointment appointment = appointments.findForUpdate(appointmentId)
            .orElseThrow(AppointmentNotFoundException::new);
        requireAssignedPhysician(appointment.clinicianId(), actor);
        if (appointment.status() != AppointmentStatus.SCHEDULED) {
            throw new EncounterStateException("Only a scheduled appointment can start an examination.");
        }
        return encounters.start(appointmentId, appointment.patientId(), appointment.clinicianId(),
            clock.instant(), actor);
    }

    /** Etkin muayeneyi ve bağlı randevuyu aynı işlemde {@code COMPLETED} durumuna geçirir. */
    public Encounter complete(UUID encounterId, EncounterStatus targetStatus, AuthenticatedStaff actor) {
        if (targetStatus != EncounterStatus.COMPLETED) {
            throw new RequestValidationException(List.of(
                new FieldViolation("status", "InvalidStatus", "must be COMPLETED")));
        }
        Encounter encounter = encounters.findById(encounterId).orElseThrow(EncounterNotFoundException::new);
        requireAssignedPhysician(encounter.physicianId(), actor);
        if (encounter.status() != EncounterStatus.IN_EXAMINATION) {
            throw new EncounterStateException("Only an active examination can be completed.");
        }
        return encounters.complete(encounterId, clock.instant(), actor);
    }

    private void requireAssignedPhysician(UUID physicianId, AuthenticatedStaff actor) {
        if (physicians.physicianIdOf(actor.accountId()).filter(physicianId::equals).isEmpty()) {
            throw new AccessDeniedException("Only the assigned physician may manage this examination");
        }
    }
}
