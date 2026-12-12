package org.hmscommunity.outpatient;

import jakarta.validation.constraints.NotNull;
import java.util.UUID;

/** OpenAPI {@code NewEncounter}. */
public record StartEncounterRequest(@NotNull UUID appointmentId) {
}
