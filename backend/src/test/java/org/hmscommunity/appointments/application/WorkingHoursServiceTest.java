package org.hmscommunity.appointments.application;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.LocalTime;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import org.hmscommunity.appointments.application.WorkingHoursRepository.WeeklyRange;
import org.hmscommunity.appointments.application.WorkingHoursService.RangeInput;
import org.hmscommunity.common.web.RequestValidationException;
import org.junit.jupiter.api.Test;

/** Çalışma saatleri doğrulaması (veritabanı gerektirmez). */
class WorkingHoursServiceTest {

    @Test
    void validRangesAreSortedByDayThenStart() {
        List<WeeklyRange> ranges = WorkingHoursService.validated(List.of(
            new RangeInput(5, "13:00", "17:00"), new RangeInput(1, "09:00", "12:00"), new RangeInput(5, "08:00", "13:00")));

        assertThat(ranges).containsExactly(
            new WeeklyRange(1, LocalTime.of(9, 0), LocalTime.of(12, 0)),
            new WeeklyRange(5, LocalTime.of(8, 0), LocalTime.of(13, 0)),
            new WeeklyRange(5, LocalTime.of(13, 0), LocalTime.of(17, 0)));
    }

    @Test
    void touchingRangesAreAllowedButOverlapsAreNot() {
        assertThat(WorkingHoursService.validated(List.of(new RangeInput(2, "09:00", "12:00"), new RangeInput(2, "12:00", "15:00"))))
            .hasSize(2);
        assertThatThrownBy(() -> WorkingHoursService.validated(List.of(
                new RangeInput(2, "09:00", "12:00"), new RangeInput(2, "11:45", "15:00"))))
            .isInstanceOfSatisfying(RequestValidationException.class, error ->
                assertThat(error.violations()).singleElement().satisfies(violation -> {
                    assertThat(violation.field()).isEqualTo("ranges");
                    assertThat(violation.code()).isEqualTo("Overlap");
                }));
    }

    @Test
    void invalidValuesNameTheField() {
        assertThatThrownBy(() -> WorkingHoursService.validated(List.of(
                new RangeInput(0, "09:00", "12:00"), new RangeInput(1, "9:00", "24:00"), new RangeInput(1, "12:00", "12:00"))))
            .isInstanceOfSatisfying(RequestValidationException.class, error ->
                assertThat(error.violations()).extracting(violation -> violation.field())
                    .containsExactly("ranges[0].dayOfWeek", "ranges[1].start", "ranges[1].end", "ranges[2].end"));
        assertThatThrownBy(() -> WorkingHoursService.validated(null)).isInstanceOf(RequestValidationException.class);
        List<RangeInput> withNull = new ArrayList<>(Collections.singletonList(null));
        assertThatThrownBy(() -> WorkingHoursService.validated(withNull)).isInstanceOf(RequestValidationException.class);
    }

    /** #192: istemcinin okuduğu program, sırasından bağımsız olarak kayıtlı programla karşılaştırılır. */
    @Test
    void theExpectedScheduleIsComparedByContent() {
        List<WeeklyRange> saved = List.of(new WeeklyRange(1, LocalTime.of(9, 0), LocalTime.of(12, 0)),
            new WeeklyRange(5, LocalTime.of(13, 0), LocalTime.of(17, 0)));

        assertThat(WorkingHoursService.matches(saved, List.of(new RangeInput(5, "13:00", "17:00"), new RangeInput(1, "09:00", "12:00"))))
            .isTrue();
        assertThat(WorkingHoursService.matches(saved, List.of(new RangeInput(1, "09:00", "12:00")))).isFalse();
        assertThat(WorkingHoursService.matches(saved, List.of(new RangeInput(5, "13:00", "17:15"), new RangeInput(1, "09:00", "12:00"))))
            .isFalse();
        assertThat(WorkingHoursService.matches(saved, new ArrayList<>(Collections.singletonList(null)))).isFalse();
        assertThat(WorkingHoursService.matches(List.of(), List.of())).isTrue();
    }

    @Test
    void scheduleSizeIsLimited() {
        List<RangeInput> many = new ArrayList<>();
        for (int index = 0; index <= WorkingHoursService.MAX_RANGES; index++) {
            many.add(new RangeInput(1 + index % 7, "09:00", "09:15"));
        }
        assertThatThrownBy(() -> WorkingHoursService.validated(many)).isInstanceOf(RequestValidationException.class);
    }
}
