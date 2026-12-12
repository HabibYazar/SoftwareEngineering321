package org.hmscommunity.outpatient;

import com.fasterxml.jackson.annotation.JsonInclude;
import java.time.Instant;
import java.util.UUID;

/** OpenAPI {@code Encounter}. */
@JsonInclude(JsonInclude.Include.NON_NULL)
public record EncounterResponse(
        UUID id,
        UUID appointmentId,
        UUID patientId,
        UUID physicianId,
        EncounterStatus status,
        Instant startedAt,
        Instant completedAt) {

    static EncounterResponse from(Encounter encounter) {
        return new EncounterResponse(encounter.id(), encounter.appointmentId(), encounter.patientId(),
            encounter.physicianId(), encounter.status(), encounter.startedAt(), encounter.completedAt());
    }
}
