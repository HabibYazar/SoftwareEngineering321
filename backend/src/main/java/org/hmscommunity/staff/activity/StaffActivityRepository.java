package org.hmscommunity.staff.activity;

import java.sql.Date;
import java.time.Instant;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.hmscommunity.common.DateRange;
import org.hmscommunity.common.persistence.DatabaseAccess;
import org.hmscommunity.staff.activity.DutyCalendar.Shift;
import org.hmscommunity.staff.activity.DutyCalendar.WeeklyHours;
import org.springframework.stereotype.Repository;

/**
 * Doktor dizinindeki hekimlerin görev ve randevu sayıları. Sorgu sayısı hekim sayısından bağımsızdır (N+1 yok) ve
 * hiçbiri hasta bilgisi döndürmez.
 */
@Repository
class StaffActivityRepository {

    private final DatabaseAccess database;

    StaffActivityRepository(DatabaseAccess database) {
        this.database = database;
    }

    record Doctor(UUID id, String displayName, UUID departmentId, String department, String specialty) {
    }

    /** Bir hekimin bir gündeki ve durumdaki randevu sayısı. */
    record AppointmentCount(UUID physicianId, LocalDate date, String status, int count) {
    }

    List<Doctor> doctors() {
        return database.jdbc().sql("""
                SELECT d.id, d.display_name, d.department_id, d.department, s.specialty
                FROM doctors d JOIN staff_members s ON s.id = d.id
                ORDER BY d.last_name COLLATE "tr-TR-x-icu", d.first_name COLLATE "tr-TR-x-icu", d.id
                """)
            .query((row, rowNumber) -> new Doctor(row.getObject("id", UUID.class), row.getString("display_name"),
                row.getObject("department_id", UUID.class), row.getString("department"), row.getString("specialty")))
            .list();
    }

    Map<UUID, List<WeeklyHours>> weeklyHours() {
        Map<UUID, List<WeeklyHours>> result = new HashMap<>();
        database.jdbc().sql("SELECT staff_member_id, day_of_week, starts_at, ends_at FROM physician_working_hours")
            .query(row -> {
                result.computeIfAbsent(row.getObject("staff_member_id", UUID.class), id -> new ArrayList<>())
                    .add(new WeeklyHours(row.getInt("day_of_week"), row.getObject("starts_at", java.time.LocalTime.class),
                        row.getObject("ends_at", java.time.LocalTime.class)));
            });
        return result;
    }

    /** {@code [from, to)} ile kesişen vardiyalar, başlangıca göre sıralı. */
    Map<UUID, List<Shift>> shifts(Instant from, Instant to) {
        Map<UUID, List<Shift>> result = new HashMap<>();
        database.jdbc().sql("""
                SELECT staff_member_id, shift_type, starts_at, ends_at FROM physician_shifts
                WHERE starts_at < ? AND ends_at > ? ORDER BY starts_at
                """)
            .params(to.atOffset(ZoneOffset.UTC), from.atOffset(ZoneOffset.UTC))
            .query(row -> {
                result.computeIfAbsent(row.getObject("staff_member_id", UUID.class), id -> new ArrayList<>())
                    .add(new Shift(row.getString("shift_type"), row.getObject("starts_at", OffsetDateTime.class).toInstant(),
                        row.getObject("ends_at", OffsetDateTime.class).toInstant()));
            });
        return result;
    }

    List<AppointmentCount> appointments(DateRange range) {
        return database.jdbc().sql("""
                SELECT physician_id, (starts_at AT TIME ZONE ?)::date AS day, status, count(*) AS total
                FROM appointments WHERE starts_at >= ? AND starts_at < ? GROUP BY 1, 2, 3
                """)
            .params(range.zone().getId(), range.start().atOffset(ZoneOffset.UTC), range.end().atOffset(ZoneOffset.UTC))
            .query((row, rowNumber) -> new AppointmentCount(row.getObject("physician_id", UUID.class),
                row.getObject("day", LocalDate.class), row.getString("status"), row.getInt("total")))
            .list();
    }

    /** Bugün başlattığı muayenesi süren hekimler. */
    Set<UUID> examining(LocalDate today, ZoneId zone) {
        return new HashSet<>(database.jdbc().sql("""
                SELECT DISTINCT physician_id FROM encounters
                WHERE status = 'IN_EXAMINATION' AND (started_at AT TIME ZONE ?)::date = ?
                """).params(zone.getId(), Date.valueOf(today)).query(UUID.class).list());
    }
}
