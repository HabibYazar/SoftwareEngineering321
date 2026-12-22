package org.hmscommunity.staff.activity;

import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.ZonedDateTime;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Comparator;
import java.util.List;
import org.hmscommunity.common.DateRange;

/**
 * Hekimin planlı görev süresini haftalık çalışma saatleri ve vardiyalardan hesaplayan saf (yan etkisiz) kural.
 *
 * <p>Üst üste binen dönemler tek sayılır (ör. nöbet sırasındaki mesai iki kez toplanmaz). Sonuç planlanan süredir;
 * sistemde fiilen çalışılan süre kaydı yoktur.
 */
final class DutyCalendar {

    /** Kapsama tablosunun gün içi dilimleri: 12 adet iki saatlik dilim. */
    static final int BLOCKS_PER_DAY = 12;
    private static final int BLOCK_MINUTES = 24 * 60 / BLOCKS_PER_DAY;

    private DutyCalendar() {
    }

    /** Bitiş hariçtir. */
    record Period(Instant startsAt, Instant endsAt) {
        boolean contains(Instant instant) {
            return !instant.isBefore(startsAt) && instant.isBefore(endsAt);
        }
    }

    /** @param dayOfWeek ISO: 1 Pazartesi – 7 Pazar */
    record WeeklyHours(int dayOfWeek, LocalTime startsAt, LocalTime endsAt) {
    }

    record Shift(String type, Instant startsAt, Instant endsAt) {
        long minutes() {
            return Duration.between(startsAt, endsAt).toMinutes();
        }
    }

    /** Haftalık saatler ile vardiyaların birleşimi; aralığa kesilmiş, birleştirilmiş ve sıralı. */
    static List<Period> periods(DateRange range, Collection<WeeklyHours> weekly, Collection<Shift> shifts) {
        List<Period> all = new ArrayList<>();
        for (LocalDate date : range.dates()) {
            for (WeeklyHours hours : weekly) {
                if (hours.dayOfWeek() == date.getDayOfWeek().getValue()) {
                    add(all, range, date.atTime(hours.startsAt()).atZone(range.zone()).toInstant(),
                        date.atTime(hours.endsAt()).atZone(range.zone()).toInstant());
                }
            }
        }
        shifts.forEach(shift -> add(all, range, shift.startsAt(), shift.endsAt()));
        return merge(all);
    }

    private static void add(List<Period> target, DateRange range, Instant startsAt, Instant endsAt) {
        Instant start = startsAt.isBefore(range.start()) ? range.start() : startsAt;
        Instant end = endsAt.isAfter(range.end()) ? range.end() : endsAt;
        if (start.isBefore(end)) {
            target.add(new Period(start, end));
        }
    }

    private static List<Period> merge(List<Period> periods) {
        periods.sort(Comparator.comparing(Period::startsAt));
        List<Period> merged = new ArrayList<>();
        for (Period next : periods) {
            Period last = merged.isEmpty() ? null : merged.get(merged.size() - 1);
            if (last != null && !next.startsAt().isAfter(last.endsAt())) {
                if (next.endsAt().isAfter(last.endsAt())) {
                    merged.set(merged.size() - 1, new Period(last.startsAt(), next.endsAt()));
                }
            } else {
                merged.add(next);
            }
        }
        return List.copyOf(merged);
    }

    /** Aralıktaki her gün için planlı dakika; gece yarısını aşan dönem günlere bölünür. */
    static int[] minutesPerDay(DateRange range, List<Period> periods) {
        List<LocalDate> dates = range.dates();
        int[] minutes = new int[dates.size()];
        for (Period period : periods) {
            ZonedDateTime start = period.startsAt().atZone(range.zone());
            for (LocalDate date = start.toLocalDate(); ; date = date.plusDays(1)) {
                Instant dayStart = date.atStartOfDay(range.zone()).toInstant();
                Instant dayEnd = date.plusDays(1).atStartOfDay(range.zone()).toInstant();
                if (!dayStart.isBefore(period.endsAt())) {
                    break;
                }
                minutes[(int) java.time.temporal.ChronoUnit.DAYS.between(range.from(), date)] += overlap(period, dayStart, dayEnd);
            }
        }
        return minutes;
    }

    /**
     * Haftanın günü × iki saatlik dilim başına görevde olma oranı (0–100), aralıktaki o günlerin ortalaması.
     * İndeks: {@code (ISO gün - 1) * 12 + dilim}. Aralıkta hiç geçmeyen gün 0'dır.
     */
    static int[] weeklyCoverage(DateRange range, List<Period> periods) {
        long[] minutes = new long[7 * BLOCKS_PER_DAY];
        int[] days = new int[7];
        range.dates().forEach(date -> days[date.getDayOfWeek().getValue() - 1]++);
        for (Period period : periods) {
            ZonedDateTime cursor = period.startsAt().atZone(range.zone());
            while (cursor.toInstant().isBefore(period.endsAt())) {
                int block = cursor.getHour() * 60 / BLOCK_MINUTES;
                ZonedDateTime next = cursor.toLocalDate().atStartOfDay(range.zone()).plusMinutes((block + 1L) * BLOCK_MINUTES);
                minutes[(cursor.getDayOfWeek().getValue() - 1) * BLOCKS_PER_DAY + block] +=
                    overlap(period, cursor.toInstant(), next.toInstant());
                cursor = next;
            }
        }
        int[] coverage = new int[minutes.length];
        for (int index = 0; index < minutes.length; index++) {
            int count = days[index / BLOCKS_PER_DAY];
            coverage[index] = count == 0 ? 0 : (int) Math.min(100, Math.round(100.0 * minutes[index] / (count * (double) BLOCK_MINUTES)));
        }
        return coverage;
    }

    private static int overlap(Period period, Instant from, Instant to) {
        Instant start = period.startsAt().isAfter(from) ? period.startsAt() : from;
        Instant end = period.endsAt().isBefore(to) ? period.endsAt() : to;
        return start.isBefore(end) ? (int) Duration.between(start, end).toMinutes() : 0;
    }
}
