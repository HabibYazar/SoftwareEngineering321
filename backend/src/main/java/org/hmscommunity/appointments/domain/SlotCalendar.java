package org.hmscommunity.appointments.domain;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.time.ZonedDateTime;
import java.util.Collection;
import java.util.List;
import java.util.TreeSet;

/** Çalışma saatlerinden 15 dakikalık slotları hesaplayan saf (yan etkisiz) kural. */
public final class SlotCalendar {

    private SlotCalendar() {
    }

    /**
     * Verilen gündeki tüm slotlar, zaman sırasıyla. Aralığa tam sığmayan son parça slot sayılmaz;
     * çakışan aralıklar aynı slotu iki kez üretmez; saat değişiminde var olmayan yerel saatler atlanır.
     */
    public static List<TimeSlot> slots(LocalDate date, ZoneId zone, Collection<WorkingInterval> hours) {
        TreeSet<TimeSlot> slots = new TreeSet<>((first, second) -> first.startsAt().compareTo(second.startsAt()));
        for (WorkingInterval interval : hours) {
            LocalDateTime end = date.atTime(interval.endsAt());
            for (LocalDateTime start = date.atTime(interval.startsAt());
                    !start.plus(TimeSlot.LENGTH).isAfter(end); start = start.plus(TimeSlot.LENGTH)) {
                ZonedDateTime zoned = start.atZone(zone);
                if (zoned.toLocalDateTime().equals(start)) {
                    slots.add(TimeSlot.startingAt(zoned.toInstant()));
                }
            }
        }
        return List.copyOf(slots);
    }

    /** Slot, doktorun o günkü çalışma saatlerinden birine tam olarak sığıyor mu? */
    public static boolean isWithin(TimeSlot slot, ZoneId zone, Collection<WorkingInterval> hours) {
        LocalDate date = slot.startsAt().atZone(zone).toLocalDate();
        return slots(date, zone, hours).contains(slot);
    }
}
