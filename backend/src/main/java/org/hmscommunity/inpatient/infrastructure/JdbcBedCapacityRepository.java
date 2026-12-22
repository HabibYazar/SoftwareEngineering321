package org.hmscommunity.inpatient.infrastructure;

import java.sql.Date;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.hmscommunity.common.DateRange;
import org.hmscommunity.common.persistence.DatabaseAccess;
import org.hmscommunity.inpatient.application.BedCapacity.DayCapacity;
import org.hmscommunity.inpatient.application.BedCapacity.WardDay;
import org.hmscommunity.inpatient.application.BedCapacityRepository;
import org.hmscommunity.inpatient.application.BedCounts;
import org.hmscommunity.inpatient.domain.BedStatus;
import org.springframework.stereotype.Repository;

/** {@link BedCapacityRepository} için PostgreSQL uygulaması (V18, V19, V22). */
@Repository
class JdbcBedCapacityRepository implements BedCapacityRepository {

    private final DatabaseAccess database;

    JdbcBedCapacityRepository(DatabaseAccess database) {
        this.database = database;
    }

    @Override
    public List<WardRow> wards() {
        return database.jdbc().sql("""
                SELECT w.id, w.name, d.id AS department_id, d.name AS department
                FROM hospital_wards w LEFT JOIN departments d ON d.id = w.department_id
                WHERE w.is_active ORDER BY w.name COLLATE "tr-TR-x-icu", w.id
                """)
            .query((row, rowNumber) -> new WardRow(row.getObject("id", UUID.class), row.getString("name"),
                row.getObject("department_id", UUID.class), row.getString("department")))
            .list();
    }

    @Override
    public List<FloorRow> floors() {
        return database.jdbc().sql("""
                SELECT id, building, name, level FROM hospital_floors ORDER BY building COLLATE "tr-TR-x-icu", level
                """)
            .query((row, rowNumber) -> new FloorRow(row.getObject("id", UUID.class), row.getString("building"),
                row.getString("name"), row.getInt("level")))
            .list();
    }

    @Override
    public List<BedRow> beds(Instant cleaningDelayedBefore) {
        return database.jdbc().sql("""
                SELECT b.ward_id, r.id AS room_id, r.number, coalesce(r.floor_id, e.floor_id) AS floor_id, b.status, count(*) AS total,
                       count(*) FILTER (WHERE b.status = 'CLEANING' AND b.status_changed_at < ?) AS delayed
                FROM hospital_beds b
                JOIN hospital_wards w ON w.id = b.ward_id AND w.is_active
                LEFT JOIN hospital_rooms r ON r.id = b.room_id
                LEFT JOIN facility_map_elements e ON e.bed_id = b.id
                GROUP BY 1, 2, 3, 4, 5
                """)
            .param(cleaningDelayedBefore.atOffset(ZoneOffset.UTC))
            .query((row, rowNumber) -> new BedRow(row.getObject("ward_id", UUID.class), row.getObject("room_id", UUID.class),
                row.getString("number"), row.getObject("floor_id", UUID.class), BedStatus.valueOf(row.getString("status")),
                row.getInt("total"), row.getInt("delayed")))
            .list();
    }

    @Override
    public List<WardFloor> wardFloors() {
        return database.jdbc().sql("""
                SELECT DISTINCT e.ward_id, e.floor_id, f.level
                FROM facility_map_elements e JOIN hospital_floors f ON f.id = e.floor_id
                WHERE e.ward_id IS NOT NULL ORDER BY f.level
                """)
            .query((row, rowNumber) -> new WardFloor(row.getObject("ward_id", UUID.class), row.getObject("floor_id", UUID.class)))
            .list();
    }

    /** Gün sonu sayımı: günün bitişinde (bugün için şu an) açık olan yatışlar ve o ana kadar eklenmiş yataklar. */
    @Override
    public List<DayCapacity> trend(DateRange range, Instant now) {
        String zone = range.zone().getId();
        List<Row> rows = database.jdbc().sql("""
                WITH days AS (
                    SELECT d::date AS day, least(((d::date + 1)::timestamp AT TIME ZONE :zone), :now) AS at,
                           (d::date::timestamp AT TIME ZONE :zone) AS starts, ((d::date + 1)::timestamp AT TIME ZONE :zone) AS ends
                    FROM generate_series(CAST(:from AS date), CAST(:to AS date), interval '1 day') AS d
                )
                SELECT days.day, w.id AS ward_id,
                       (SELECT count(*) FROM hospital_beds b WHERE b.ward_id = w.id AND b.created_at <= days.at) AS beds,
                       count(a.id) FILTER (WHERE a.admitted_at <= days.at AND (a.discharged_at IS NULL OR a.discharged_at > days.at)) AS occupied,
                       count(a.id) FILTER (WHERE a.admitted_at >= days.starts AND a.admitted_at < days.ends) AS admissions,
                       count(a.id) FILTER (WHERE a.discharged_at >= days.starts AND a.discharged_at < days.ends) AS discharges
                FROM days CROSS JOIN hospital_wards w
                LEFT JOIN (admissions a JOIN hospital_beds ab ON ab.id = a.bed_id)
                       ON ab.ward_id = w.id AND a.admitted_at < days.ends AND (a.discharged_at IS NULL OR a.discharged_at >= days.starts)
                WHERE w.is_active AND days.starts <= :now
                GROUP BY days.day, days.at, w.id, w.name ORDER BY days.day, w.name COLLATE "tr-TR-x-icu"
                """)
            .param("zone", zone).param("now", now.atOffset(ZoneOffset.UTC))
            .param("from", Date.valueOf(range.from())).param("to", Date.valueOf(range.to()))
            .query((row, rowNumber) -> new Row(row.getObject("day", LocalDate.class), row.getObject("ward_id", UUID.class),
                row.getInt("beds"), row.getInt("occupied"), row.getInt("admissions"), row.getInt("discharges")))
            .list();
        Map<LocalDate, List<Row>> byDay = new LinkedHashMap<>();
        rows.forEach(row -> byDay.computeIfAbsent(row.day(), day -> new ArrayList<>()).add(row));
        return byDay.entrySet().stream().map(entry -> {
            int occupied = entry.getValue().stream().mapToInt(Row::occupied).sum();
            int beds = entry.getValue().stream().mapToInt(Row::beds).sum();
            return new DayCapacity(entry.getKey(), occupied, beds, BedCounts.percentage(occupied, beds),
                entry.getValue().stream().mapToInt(Row::admissions).sum(), entry.getValue().stream().mapToInt(Row::discharges).sum(),
                entry.getValue().stream().map(row -> new WardDay(row.wardId(), row.occupied(), row.beds())).toList());
        }).toList();
    }

    private record Row(LocalDate day, UUID wardId, int beds, int occupied, int admissions, int discharges) {
    }
}
