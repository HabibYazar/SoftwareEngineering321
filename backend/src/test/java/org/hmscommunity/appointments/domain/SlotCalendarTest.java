package org.hmscommunity.appointments.domain;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.ZoneId;
import java.util.List;
import org.junit.jupiter.api.Test;

class SlotCalendarTest {

    private static final ZoneId ISTANBUL = ZoneId.of("Europe/Istanbul");
    private static final LocalDate DAY = LocalDate.of(2026, 12, 1);

    private static WorkingInterval hours(String from, String to) {
        return new WorkingInterval(LocalTime.parse(from), LocalTime.parse(to));
    }

    @Test
    void slotsCoverEveryIntervalInOrderWithoutTheLunchBreak() {
        List<TimeSlot> slots = SlotCalendar.slots(DAY, ISTANBUL, List.of(hours("13:00", "13:30"), hours("09:00", "09:30")));

        assertThat(slots).extracting(slot -> slot.startsAt().atZone(ISTANBUL).toLocalTime().toString())
            .containsExactly("09:00", "09:15", "13:00", "13:15");
        assertThat(slots).allSatisfy(slot ->
            assertThat(Duration.between(slot.startsAt(), slot.endsAt())).isEqualTo(Duration.ofMinutes(15)));
    }

    @Test
    void localHoursAreConvertedWithTheHospitalZone() {
        assertThat(SlotCalendar.slots(DAY, ISTANBUL, List.of(hours("09:00", "09:15"))))
            .containsExactly(TimeSlot.startingAt(Instant.parse("2026-12-01T06:00:00Z")));
    }

    @Test
    void incompleteTrailingPartIsNotASlotAndOverlapsAreNotDuplicated() {
        assertThat(SlotCalendar.slots(DAY, ISTANBUL, List.of(hours("09:00", "09:20")))).hasSize(1);
        assertThat(SlotCalendar.slots(DAY, ISTANBUL, List.of(hours("09:00", "10:00"), hours("09:30", "10:30")))).hasSize(6);
        assertThat(SlotCalendar.slots(DAY, ISTANBUL, List.of())).isEmpty();
    }

    @Test
    void localTimesSkippedByDaylightSavingAreNotOffered() {
        // Berlin 2026-03-29: 02:00-03:00 arası yoktur.
        assertThat(SlotCalendar.slots(LocalDate.of(2026, 3, 29), ZoneId.of("Europe/Berlin"), List.of(hours("01:45", "03:15"))))
            .extracting(slot -> slot.startsAt().toString())
            .containsExactly("2026-03-29T00:45:00Z", "2026-03-29T01:00:00Z");
    }

    @Test
    void slotIsWithinOnlyWhenItFitsCompletely() {
        List<WorkingInterval> morning = List.of(hours("09:00", "12:00"));

        assertThat(SlotCalendar.isWithin(TimeSlot.startingAt(Instant.parse("2026-12-01T08:45:00Z")), ISTANBUL, morning)).isTrue();
        assertThat(SlotCalendar.isWithin(TimeSlot.startingAt(Instant.parse("2026-12-01T09:00:00Z")), ISTANBUL, morning)).isFalse();
        assertThat(SlotCalendar.isWithin(TimeSlot.startingAt(Instant.parse("2026-12-01T05:45:00Z")), ISTANBUL, morning)).isFalse();
        assertThat(SlotCalendar.isWithin(TimeSlot.startingAt(Instant.parse("2026-12-01T06:05:00Z")), ISTANBUL, morning)).isFalse();
    }

    @Test
    void alignmentAcceptsOnlyExactQuarterHours() {
        assertThat(TimeSlot.isAligned(Instant.parse("2026-12-01T06:15:00Z"))).isTrue();
        assertThat(TimeSlot.isAligned(Instant.parse("2026-12-01T06:10:00Z"))).isFalse();
        assertThat(TimeSlot.isAligned(Instant.parse("2026-12-01T06:15:01Z"))).isFalse();
        assertThat(TimeSlot.isAligned(Instant.parse("2026-12-01T06:15:00.001Z"))).isFalse();
    }
}
