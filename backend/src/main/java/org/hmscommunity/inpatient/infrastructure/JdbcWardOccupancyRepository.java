package org.hmscommunity.inpatient.infrastructure;

import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.UUID;
import org.hmscommunity.common.persistence.DatabaseAccess;
import org.hmscommunity.inpatient.application.WardOccupancyRepository;
import org.hmscommunity.inpatient.domain.BedStatus;
import org.springframework.stereotype.Repository;

/** US-22 (#168): PostgreSQL okuma modeli (V15, V19). Hasta bilgisi döndürmez ve yatak değiştirmez. */
@Repository
class JdbcWardOccupancyRepository implements WardOccupancyRepository {
    private final DatabaseAccess database;

    JdbcWardOccupancyRepository(DatabaseAccess database) {
        this.database = database;
    }

    @Override
    public List<Ward> list(boolean includeClosed) {
        var rows = database.jdbc().sql("""
                SELECT w.id AS ward_id, w.name AS ward_name, w.is_active,
                       b.id AS bed_id, b.label AS bed_label, b.status, b.status_reason, b.status_changed_at, b.version
                  FROM hospital_wards w
             LEFT JOIN hospital_beds b ON b.ward_id = w.id
                 WHERE w.is_active OR ?
              ORDER BY w.name COLLATE "tr-TR-x-icu", w.id, b.label COLLATE "tr-TR-x-icu", b.id
                """).param(includeClosed).query((rs, index) -> new Row(
                    rs.getObject("ward_id", UUID.class), rs.getString("ward_name"), rs.getBoolean("is_active"),
                    rs.getObject("bed_id", UUID.class), rs.getString("bed_label"), rs.getString("status"),
                    rs.getString("status_reason"), rs.getObject("status_changed_at", OffsetDateTime.class),
                    rs.getLong("version"))).list();

        var wards = new LinkedHashMap<UUID, MutableWard>();
        for (Row row : rows) {
            MutableWard ward = wards.computeIfAbsent(row.wardId(),
                id -> new MutableWard(id, row.wardName(), row.active(), new ArrayList<>()));
            if (row.bedId() != null) {
                ward.beds().add(new Bed(row.bedId(), row.bedLabel(), BedStatus.valueOf(row.status()), row.statusReason(),
                    row.statusChangedAt().toInstant(), row.version()));
            }
        }
        return wards.values().stream()
            .map(ward -> new Ward(ward.id(), ward.name(), ward.active(), List.copyOf(ward.beds())))
            .toList();
    }

    private record Row(UUID wardId, String wardName, boolean active, UUID bedId, String bedLabel, String status,
            String statusReason, OffsetDateTime statusChangedAt, long version) {
    }

    private record MutableWard(UUID id, String name, boolean active, List<Bed> beds) {
    }
}
