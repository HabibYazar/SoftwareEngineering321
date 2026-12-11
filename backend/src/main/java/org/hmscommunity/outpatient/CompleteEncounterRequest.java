package org.hmscommunity.outpatient;

import jakarta.validation.constraints.NotNull;

/** OpenAPI {@code completeEncounter} istek gövdesi. */
public record CompleteEncounterRequest(@NotNull EncounterStatus status) {
}
