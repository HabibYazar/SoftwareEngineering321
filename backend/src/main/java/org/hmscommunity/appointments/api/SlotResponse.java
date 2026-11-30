package org.hmscommunity.appointments.api;

import java.time.OffsetDateTime;
import java.time.ZoneId;
import org.hmscommunity.appointments.domain.TimeSlot;

/** OpenAPI {@code AppointmentSlot}: randevu verilebilecek boş slot. */
public record SlotResponse(OffsetDateTime startsAt, OffsetDateTime endsAt) {

    static SlotResponse from(TimeSlot slot, ZoneId zone) {
        return new SlotResponse(slot.startsAt().atZone(zone).toOffsetDateTime(),
            slot.endsAt().atZone(zone).toOffsetDateTime());
    }
}
