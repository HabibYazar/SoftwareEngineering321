package org.hmscommunity.common;

import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.List;
import org.hmscommunity.common.web.FieldViolation;
import org.hmscommunity.common.web.RequestValidationException;

/**
 * Analiz ekranlarının ortak tarih aralığı; iki uç da dahildir ve hastane saat dilimindeki günlerdir.
 */
public record DateRange(LocalDate from, LocalDate to, ZoneId zone) {

    public static final int DEFAULT_DAYS = 30;
    public static final int MAX_DAYS = 366;

    /** Verilmeyen uç, son {@value #DEFAULT_DAYS} gün olacak şekilde tamamlanır; geçersiz aralık 400 döndürür. */
    public static DateRange of(LocalDate from, LocalDate to, LocalDate today, ZoneId zone) {
        LocalDate end = to != null ? to : from == null ? today : from.plusDays(DEFAULT_DAYS - 1L);
        LocalDate start = from != null ? from : end.minusDays(DEFAULT_DAYS - 1L);
        List<FieldViolation> violations = new ArrayList<>();
        if (end.isBefore(start)) {
            violations.add(new FieldViolation("to", "BeforeStart", "must not be before from"));
        } else if (ChronoUnit.DAYS.between(start, end) >= MAX_DAYS) {
            violations.add(new FieldViolation("to", "Range", "must be at most " + MAX_DAYS + " days after from"));
        }
        if (start.getYear() < 1900 || end.getYear() > 2200) {
            violations.add(new FieldViolation("from", "Range", "must be between the years 1900 and 2200"));
        }
        if (!violations.isEmpty()) {
            throw new RequestValidationException(violations);
        }
        return new DateRange(start, end, zone);
    }

    public Instant start() {
        return from.atStartOfDay(zone).toInstant();
    }

    /** Son günün bitişi (hariç). */
    public Instant end() {
        return to.plusDays(1).atStartOfDay(zone).toInstant();
    }

    public List<LocalDate> dates() {
        return from.datesUntil(to.plusDays(1)).toList();
    }
}
