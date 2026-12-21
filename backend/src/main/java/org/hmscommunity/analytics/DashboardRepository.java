package org.hmscommunity.analytics;

import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.List;
import java.util.UUID;
import org.hmscommunity.analytics.Dashboard.AdmissionDay;
import org.hmscommunity.analytics.Dashboard.Patients;
import org.hmscommunity.common.DateRange;
import org.hmscommunity.common.persistence.DatabaseAccess;
import org.springframework.stereotype.Repository;

/** Gösterge paneli sayımları. Her sorgu toplu sayım yapar; hasta satırı okunmaz. */
@Repository
class DashboardRepository {

    private final DatabaseAccess database;

    DashboardRepository(DatabaseAccess database) {
        this.database = database;
    }

    record AppointmentCount(LocalDate date, UUID departmentId, String department, String status, int count) {
    }

    record LaboratoryCount(LocalDate date, String status, String flag, int count) {
    }

    Patients patients(DateRange range) {
        return database.jdbc().sql("""
                SELECT count(*) AS total, count(*) FILTER (WHERE created_at >= ? AND created_at < ?) AS registered FROM patients
                """).params(range.start().atOffset(ZoneOffset.UTC), range.end().atOffset(ZoneOffset.UTC))
            .query((row, rowNumber) -> new Patients(row.getInt("total"), row.getInt("registered"))).single();
    }

    /** @param physicianId verilirse yalnızca o hekimin randevuları */
    List<AppointmentCount> appointments(DateRange range, UUID physicianId) {
        return database.jdbc().sql("""
                SELECT (a.starts_at AT TIME ZONE :zone)::date AS day, d.id AS department_id, d.name AS department, a.status, count(*) AS total
                FROM appointments a
                LEFT JOIN doctor_departments dd ON dd.staff_member_id = a.physician_id
                LEFT JOIN departments d ON d.id = dd.department_id
                WHERE a.starts_at >= :from AND a.starts_at < :to AND (CAST(:physician AS uuid) IS NULL OR a.physician_id = :physician)
                GROUP BY 1, 2, 3, 4
                """)
            .param("zone", range.zone().getId()).param("from", range.start().atOffset(ZoneOffset.UTC))
            .param("to", range.end().atOffset(ZoneOffset.UTC)).param("physician", physicianId)
            .query((row, rowNumber) -> new AppointmentCount(row.getObject("day", LocalDate.class),
                row.getObject("department_id", UUID.class), row.getString("department"), row.getString("status"), row.getInt("total")))
            .list();
    }

    /** Başlangıcı verilen andan önce olup hâlâ başlatılmamış randevular (bugün). */
    int notStarted(Instant dayStart, Instant before, UUID physicianId) {
        return database.jdbc().sql("""
                SELECT count(*) FROM appointments
                WHERE status = 'SCHEDULED' AND starts_at >= :from AND starts_at < :to
                  AND (CAST(:physician AS uuid) IS NULL OR physician_id = :physician)
                """).param("from", dayStart.atOffset(ZoneOffset.UTC)).param("to", before.atOffset(ZoneOffset.UTC))
            .param("physician", physicianId).query(Integer.class).single();
    }

    int currentInpatients() {
        return database.jdbc().sql("SELECT count(*) FROM admissions WHERE discharged_at IS NULL").query(Integer.class).single();
    }

    /** Aralığın her günü; gelecekteki günler dahil edilmez. */
    List<AdmissionDay> admissions(DateRange range, Instant now) {
        return database.jdbc().sql("""
                WITH days AS (
                    SELECT d::date AS day, (d::date::timestamp AT TIME ZONE :zone) AS starts,
                           ((d::date + 1)::timestamp AT TIME ZONE :zone) AS ends
                    FROM generate_series(CAST(:from AS date), CAST(:to AS date), interval '1 day') AS d
                )
                SELECT days.day, count(a.id) FILTER (WHERE a.admitted_at >= days.starts) AS admissions,
                       count(a.id) FILTER (WHERE a.discharged_at < days.ends) AS discharges,
                       count(a.id) FILTER (WHERE a.admitted_at <= least(days.ends, :now)
                                             AND (a.discharged_at IS NULL OR a.discharged_at > least(days.ends, :now))) AS inpatients
                FROM days LEFT JOIN admissions a
                       ON a.admitted_at < days.ends AND (a.discharged_at IS NULL OR a.discharged_at >= days.starts)
                WHERE days.starts <= :now GROUP BY days.day ORDER BY days.day
                """)
            .param("zone", range.zone().getId()).param("from", java.sql.Date.valueOf(range.from()))
            .param("to", java.sql.Date.valueOf(range.to())).param("now", now.atOffset(ZoneOffset.UTC))
            .query((row, rowNumber) -> new AdmissionDay(row.getObject("day", LocalDate.class), row.getInt("admissions"),
                row.getInt("discharges"), row.getInt("inpatients")))
            .list();
    }

    List<LaboratoryCount> laboratory(DateRange range) {
        return database.jdbc().sql("""
                SELECT (created_at AT TIME ZONE ?)::date AS day, status, result_flag, count(*) AS total
                FROM lab_requests WHERE created_at >= ? AND created_at < ? GROUP BY 1, 2, 3
                """).params(range.zone().getId(), range.start().atOffset(ZoneOffset.UTC), range.end().atOffset(ZoneOffset.UTC))
            .query((row, rowNumber) -> new LaboratoryCount(row.getObject("day", LocalDate.class), row.getString("status"),
                row.getString("result_flag"), row.getInt("total")))
            .list();
    }

    int laboratoryPendingSince(Instant before) {
        return database.jdbc().sql("SELECT count(*) FROM lab_requests WHERE status = 'REQUESTED' AND created_at < ?")
            .param(before.atOffset(ZoneOffset.UTC)).query(Integer.class).single();
    }
}
