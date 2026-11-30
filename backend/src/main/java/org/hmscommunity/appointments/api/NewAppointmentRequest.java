package org.hmscommunity.appointments.api;

import jakarta.validation.constraints.NotNull;
import java.time.OffsetDateTime;
import java.util.UUID;

/** OpenAPI {@code NewAppointment}. Zamanlar saat dilimi bilgisiyle (ISO 8601) gönderilir. */
public record NewAppointmentRequest(
    @NotNull UUID patientId,
    @NotNull UUID clinicianId,
    @NotNull OffsetDateTime startsAt,
    @NotNull OffsetDateTime endsAt) {
}
