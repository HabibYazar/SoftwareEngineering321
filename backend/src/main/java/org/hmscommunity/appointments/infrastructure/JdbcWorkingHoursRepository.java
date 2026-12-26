package org.hmscommunity.appointments.infrastructure;

import java.time.LocalTime;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import org.hmscommunity.appointments.application.WorkingHoursRepository;
import org.hmscommunity.common.persistence.DatabaseAccess;
import org.hmscommunity.security.AuthenticatedStaff;
import org.springframework.stereotype.Repository;

/**
 * Çalışma saatlerini PostgreSQL'de saklar ({@code physician_working_hours}). Yazma izni ({@code DEPARTMENT_MANAGE})
 * ve çakışma kuralı (HB006) veritabanı tetikleyicilerindedir; her satır değişikliği önceki/sonraki değerleriyle loglanır.
 */
@Repository
class JdbcWorkingHoursRepository implements WorkingHoursRepository {

    private final DatabaseAccess database;

    JdbcWorkingHoursRepository(DatabaseAccess database) {
        this.database = database;
    }

    @Override
    public boolean isPhysician(UUID staffMemberId) {
        return database.jdbc().sql("""
                SELECT EXISTS (SELECT 1 FROM staff_members s JOIN roles r ON r.id = s.role_id
                               WHERE s.id = ? AND r.is_physician)
                """)
            .param(staffMemberId).query(Boolean.class).single();
    }

    @Override
    public List<WeeklyRange> find(UUID staffMemberId) {
        return database.jdbc().sql("""
                SELECT day_of_week, starts_at, ends_at FROM physician_working_hours
                WHERE staff_member_id = ?
                ORDER BY day_of_week, starts_at
                """)
            .param(staffMemberId)
            .query((row, rowNumber) -> new WeeklyRange(row.getInt("day_of_week"),
                row.getObject("starts_at", LocalTime.class), row.getObject("ends_at", LocalTime.class)))
            .list();
    }

    /** Aynı hekimin programını eşzamanlı iki yönetici değiştiremesin (V14 tetikleyicisiyle aynı kilit). */
    @Override
    public void lock(UUID staffMemberId) {
        database.jdbc().sql("SELECT pg_advisory_xact_lock(7310014, hashtext(?::text))")
            .param(staffMemberId).query((row, rowNumber) -> Boolean.TRUE).single();
    }

    @Override
    public void replace(UUID staffMemberId, List<WeeklyRange> ranges, AuthenticatedStaff actor) {
        database.bind(actor.accountId(), actor.sessionId());
        lock(staffMemberId);
        Set<WeeklyRange> wanted = new HashSet<>(ranges);
        Set<WeeklyRange> current = new HashSet<>(find(staffMemberId));
        for (WeeklyRange range : current) {
            if (!wanted.contains(range)) {
                database.jdbc().sql("""
                        DELETE FROM physician_working_hours
                        WHERE staff_member_id = ? AND day_of_week = ? AND starts_at = ? AND ends_at = ?
                        """)
                    .params(staffMemberId, range.dayOfWeek(), range.startsAt(), range.endsAt()).update();
            }
        }
        for (WeeklyRange range : ranges) {
            if (!current.contains(range)) {
                database.jdbc().sql("""
                        INSERT INTO physician_working_hours (staff_member_id, day_of_week, starts_at, ends_at)
                        VALUES (?, ?, ?, ?)
                        """)
                    .params(staffMemberId, range.dayOfWeek(), range.startsAt(), range.endsAt()).update();
            }
        }
    }
}
