package org.hmscommunity.staff.activity;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.LocalTime;
import java.time.ZoneId;
import java.util.List;
import org.hmscommunity.common.DateRange;
import org.hmscommunity.staff.activity.DutyCalendar.Period;
import org.hmscommunity.staff.activity.DutyCalendar.Shift;
import org.hmscommunity.staff.activity.DutyCalendar.WeeklyHours;
import org.junit.jupiter.api.Test;

class DutyCalendarTest {

    private static final ZoneId ISTANBUL = ZoneId.of("Europe/Istanbul");
    /** Pazartesi – Pazar. */
    private static final DateRange WEEK = new DateRange(LocalDate.of(2026, 12, 21), LocalDate.of(2026, 12, 27), ISTANBUL);
    private static final List<WeeklyHours> MONDAY =
        List.of(new WeeklyHours(1, LocalTime.of(9, 0), LocalTime.of(12, 0)), new WeeklyHours(1, LocalTime.of(13, 0), LocalTime.of(17, 0)));

    private static Instant local(String dateTime) {
        return LocalDateTime.parse(dateTime).atZone(ISTANBUL).toInstant();
    }

    @Test
    void continuousMultiDayShiftIsSplitOverItsDays() {
        Shift duty = new Shift("ON_CALL", local("2026-12-21T08:00"), local("2026-12-23T08:00"));

        List<Period> periods = DutyCalendar.periods(WEEK, List.of(), List.of(duty));

        assertThat(periods).containsExactly(new Period(duty.startsAt(), duty.endsAt()));
        assertThat(DutyCalendar.minutesPerDay(WEEK, periods)).containsExactly(16 * 60, 24 * 60, 8 * 60, 0, 0, 0, 0);
    }

    @Test
    void overlappingHoursAndShiftsAreCountedOnce() {
        Shift duty = new Shift("ON_CALL", local("2026-12-21T08:00"), local("2026-12-21T14:00"));

        List<Period> periods = DutyCalendar.periods(WEEK, MONDAY, List.of(duty));

        assertThat(periods).containsExactly(new Period(local("2026-12-21T08:00"), local("2026-12-21T17:00")));
        assertThat(DutyCalendar.minutesPerDay(WEEK, periods)[0]).isEqualTo(9 * 60);
    }

    @Test
    void periodsAreClippedToTheRange() {
        Shift before = new Shift("NIGHT", local("2026-12-20T20:00"), local("2026-12-21T08:00"));
        Shift after = new Shift("NIGHT", local("2026-12-27T20:00"), local("2026-12-28T08:00"));

        assertThat(DutyCalendar.minutesPerDay(WEEK, DutyCalendar.periods(WEEK, List.of(), List.of(before, after))))
            .containsExactly(8 * 60, 0, 0, 0, 0, 0, 4 * 60);
    }

    @Test
    void coverageIsThePercentageOfEachTwoHourBlock() {
        int[] coverage = DutyCalendar.weeklyCoverage(WEEK, DutyCalendar.periods(WEEK, MONDAY, List.of()));

        assertThat(coverage).hasSize(7 * DutyCalendar.BLOCKS_PER_DAY);
        assertThat(coverage[4]).as("Monday 08-10").isEqualTo(50);
        assertThat(coverage[5]).as("Monday 10-12").isEqualTo(100);
        assertThat(coverage[6]).as("Monday 12-14").isEqualTo(50);
        assertThat(coverage[8]).as("Monday 16-18").isEqualTo(50);
        assertThat(coverage[12 + 5]).as("Tuesday").isZero();
    }
}
