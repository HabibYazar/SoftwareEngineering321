package org.hmscommunity.appointments.domain;

import java.time.Instant;

/**
 * Hekimin müsait olduğu kesintisiz dönem: haftalık çalışma saatlerinden biri veya bir vardiya (V20
 * {@code physician_available_periods}). Bitiş hariçtir.
 */
public record AvailablePeriod(Instant startsAt, Instant endsAt) {
}
