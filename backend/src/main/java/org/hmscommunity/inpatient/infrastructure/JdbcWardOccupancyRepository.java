package org.hmscommunity.inpatient.infrastructure;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.UUID;
import org.hmscommunity.common.persistence.DatabaseAccess;
import org.hmscommunity.inpatient.application.WardOccupancyRepository;
import org.springframework.stereotype.Repository;

/** PostgreSQL-backed read model. Does not expose patients or provide bed mutations. */
@Repository
class JdbcWardOccupancyRepository implements WardOccupancyRepository {
    private final DatabaseAccess database;

    JdbcWardOccupancyRepository(DatabaseAccess database) {
        this.database = database;
    }

    @Override
    public List<Ward> list() {
        var rows = database.jdbc().sql("""
                SELECT w.id AS ward_id, w.name AS ward_name,
                       b.id AS bed_id, b.label AS bed_label, b.occupied
                  FROM hospital_wards w
             LEFT JOIN hospital_beds b ON b.ward_id = w.id
                 WHERE w.is_active
              ORDER BY w.name, w.id, b.label, b.id
                """).query((rs, index) -> new Row(
                    rs.getObject("ward_id", UUID.class), rs.getString("ward_name"),
                    rs.getObject("bed_id", UUID.class), rs.getString("bed_label"),
                    rs.getBoolean("occupied"))).list();

        var wards = new LinkedHashMap<UUID, MutableWard>();
        for (Row row : rows) {
            MutableWard ward = wards.computeIfAbsent(row.wardId(),
                id -> new MutableWard(id, row.wardName(), new ArrayList<>()));
            if (row.bedId() != null) {
                ward.beds().add(new Bed(row.bedId(), row.bedLabel(), row.occupied()));
            }
        }
        return wards.values().stream()
            .map(ward -> new Ward(ward.id(), ward.name(), List.copyOf(ward.beds())))
            .toList();
    }

    private record Row(UUID wardId, String wardName, UUID bedId, String bedLabel, boolean occupied) {
    }

    private record MutableWard(UUID id, String name, List<Bed> beds) {
    }
}
