package org.hmscommunity.appointments.domain;

import java.time.LocalTime;

/** Doktorun bir gündeki kesintisiz çalışma aralığı (hastanenin yerel saati). */
public record WorkingInterval(LocalTime startsAt, LocalTime endsAt) {
}
