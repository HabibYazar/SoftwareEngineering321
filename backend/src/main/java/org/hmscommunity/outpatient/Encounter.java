package org.hmscommunity.outpatient;

import java.time.Instant;
import java.util.UUID;

/** US-15 (#108): ayaktan muayene kaydı. */
public record Encounter(
        UUID id,
        UUID appointmentId,
        UUID patientId,
        UUID physicianId,
        EncounterStatus status,
        Instant startedAt,
        Instant completedAt) {

    public boolean active() {
        return status == EncounterStatus.IN_EXAMINATION;
    }

    public EncounterReference toReference() {
        return new EncounterReference(id, appointmentId, patientId, physicianId, active());
    }
}
