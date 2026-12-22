package org.hmscommunity.common;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.LocalDate;
import java.time.ZoneId;
import org.hmscommunity.common.web.RequestValidationException;
import org.junit.jupiter.api.Test;

class DateRangeTest {

    private static final ZoneId ISTANBUL = ZoneId.of("Europe/Istanbul");
    private static final LocalDate TODAY = LocalDate.of(2026, 12, 21);

    @Test
    void missingEndsDefaultToThirtyDays() {
        assertThat(DateRange.of(null, null, TODAY, ISTANBUL)).isEqualTo(new DateRange(LocalDate.of(2026, 11, 22), TODAY, ISTANBUL));
        assertThat(DateRange.of(LocalDate.of(2026, 1, 1), null, TODAY, ISTANBUL).to()).isEqualTo(LocalDate.of(2026, 1, 30));
        assertThat(DateRange.of(null, null, TODAY, ISTANBUL).dates()).hasSize(DateRange.DEFAULT_DAYS);
    }

    @Test
    void boundariesAreHospitalMidnights() {
        DateRange day = DateRange.of(TODAY, TODAY, TODAY, ISTANBUL);

        assertThat(day.start()).isEqualTo("2026-12-20T21:00:00Z");
        assertThat(day.end()).isEqualTo("2026-12-21T21:00:00Z");
        assertThat(day.dates()).containsExactly(TODAY);
    }

    @Test
    void reversedAndTooLongRangesAreRejected() {
        assertThatThrownBy(() -> DateRange.of(TODAY, TODAY.minusDays(1), TODAY, ISTANBUL)).isInstanceOf(RequestValidationException.class);
        assertThatThrownBy(() -> DateRange.of(TODAY, TODAY.plusDays(DateRange.MAX_DAYS), TODAY, ISTANBUL))
            .isInstanceOf(RequestValidationException.class);
        assertThat(DateRange.of(TODAY, TODAY.plusDays(DateRange.MAX_DAYS - 1L), TODAY, ISTANBUL).dates()).hasSize(DateRange.MAX_DAYS);
    }
}
