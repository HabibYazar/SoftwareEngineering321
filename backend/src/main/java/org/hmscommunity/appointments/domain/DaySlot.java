package org.hmscommunity.appointments.domain;

import java.time.Instant;
import java.util.Collection;
import java.util.List;
import java.util.Set;
import java.util.TreeMap;

/** Bir slot ve durumu; dolu slotun kime ait olduğu bilgisini taşımaz. */
public record DaySlot(TimeSlot slot, SlotStatus status) {

    /**
     * Günün ilk müsait döneminden son müsait dönemine kadar her 15 dakika. Dönemlerin arasında kalan (ör. öğle
     * arası) ve başlangıcı geçmiş slotlar {@code UNAVAILABLE}, randevulu slotlar {@code BOOKED} olur. Randevu
     * alındıktan sonra çalışma saatinin dışında kalan slotlar da dolu olarak görünür.
     */
    public static List<DaySlot> of(Collection<AvailablePeriod> periods, Set<Instant> occupied, Instant now) {
        TreeMap<Instant, DaySlot> result = new TreeMap<>();
        List<TimeSlot> working = SlotCalendar.slots(periods);
        if (!working.isEmpty()) {
            Instant last = working.get(working.size() - 1).startsAt();
            for (Instant start = working.get(0).startsAt(); !start.isAfter(last); start = start.plus(TimeSlot.LENGTH)) {
                result.put(start, new DaySlot(TimeSlot.startingAt(start), SlotStatus.UNAVAILABLE));
            }
            for (TimeSlot slot : working) {
                result.put(slot.startsAt(), new DaySlot(slot, slot.startsAt().isAfter(now) ? SlotStatus.AVAILABLE
                    : SlotStatus.UNAVAILABLE));
            }
        }
        for (Instant start : occupied) {
            result.put(start, new DaySlot(TimeSlot.startingAt(start), SlotStatus.BOOKED));
        }
        return List.copyOf(result.values());
    }
}
