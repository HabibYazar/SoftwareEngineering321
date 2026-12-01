package org.hmscommunity.appointments.domain;

import java.time.Duration;
import java.time.Instant;

/** Randevu slotu: çeyrek saate hizalı, tam 15 dakika. */
public record TimeSlot(Instant startsAt, Instant endsAt) {

    public static final Duration LENGTH = Duration.ofMinutes(15);

    public static TimeSlot startingAt(Instant start) {
        return new TimeSlot(start, start.plus(LENGTH));
    }

    /** Aynı ızgaradaki iki slotun ancak başlangıçları eşitse çakışmasını sağlayan kural. */
    public static boolean isAligned(Instant start) {
        return start.getNano() == 0 && Math.floorMod(start.getEpochSecond(), LENGTH.toSeconds()) == 0;
    }
}
