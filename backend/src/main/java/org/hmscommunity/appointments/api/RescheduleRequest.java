package org.hmscommunity.appointments.api;

import jakarta.validation.constraints.NotNull;
import java.time.OffsetDateTime;

/** OpenAPI {@code AppointmentReschedule}. Doktor ve hasta değişmez; yalnızca yeni slot gönderilir. */
public record RescheduleRequest(@NotNull OffsetDateTime startsAt, @NotNull OffsetDateTime endsAt) {
}
