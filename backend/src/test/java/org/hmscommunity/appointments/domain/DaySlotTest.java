package org.hmscommunity.appointments.domain;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;
import org.junit.jupiter.api.Test;

class DaySlotTest {

    private static Instant at(String time) {
        return Instant.parse("2026-12-21T" + time + ":00Z");
    }

    private static final List<AvailablePeriod> MORNING_AND_AFTERNOON =
        List.of(new AvailablePeriod(at("06:00"), at("07:00")), new AvailablePeriod(at("08:00"), at("08:30")));

    @Test
    void everySlotIsAvailableBookedOrUnavailable() {
        List<DaySlot> slots = DaySlot.of(MORNING_AND_AFTERNOON, Set.of(at("06:30")), at("06:15"));

        Map<Instant, SlotStatus> byStart = slots.stream().collect(Collectors.toMap(slot -> slot.slot().startsAt(), DaySlot::status));
        assertThat(slots).hasSize(10).isSortedAccordingTo((a, b) -> a.slot().startsAt().compareTo(b.slot().startsAt()));
        assertThat(byStart.get(at("06:00"))).as("past").isEqualTo(SlotStatus.UNAVAILABLE);
        assertThat(byStart.get(at("06:15"))).as("already starting").isEqualTo(SlotStatus.UNAVAILABLE);
        assertThat(byStart.get(at("06:30"))).isEqualTo(SlotStatus.BOOKED);
        assertThat(byStart.get(at("06:45"))).isEqualTo(SlotStatus.AVAILABLE);
        assertThat(byStart.get(at("07:00"))).as("break").isEqualTo(SlotStatus.UNAVAILABLE);
        assertThat(byStart.get(at("08:15"))).isEqualTo(SlotStatus.AVAILABLE);
        assertThat(byStart).doesNotContainKey(at("08:30"));
    }

    @Test
    void bookedSlotOutsideChangedWorkingHoursStaysVisible() {
        assertThat(DaySlot.of(List.of(), Set.of(at("10:00")), at("05:00"))).singleElement()
            .satisfies(slot -> assertThat(slot.status()).isEqualTo(SlotStatus.BOOKED));
        assertThat(DaySlot.of(List.of(), Set.of(), at("05:00"))).isEmpty();
    }
}
