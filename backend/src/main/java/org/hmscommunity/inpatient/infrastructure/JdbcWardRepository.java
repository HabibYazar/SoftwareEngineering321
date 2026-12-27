package org.hmscommunity.inpatient.infrastructure;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.hmscommunity.common.persistence.DatabaseAccess;
import org.hmscommunity.common.persistence.PostgresErrors;
import org.hmscommunity.inpatient.application.InpatientProblems;
import org.hmscommunity.inpatient.application.WardRepository;
import org.hmscommunity.inpatient.domain.BedStatus;
import org.hmscommunity.security.AuthenticatedStaff;
import org.springframework.dao.DataAccessException;
import org.springframework.stereotype.Repository;

/** US-24 (#315): servis ve yatakları PostgreSQL'de yönetir (V19). Her yazma aktör bağlamı kurulduktan sonra yapılır. */
@Repository
class JdbcWardRepository implements WardRepository {

    private static final String BED_COLUMNS = "id, ward_id, label, status, status_reason, status_changed_at, version, "
        + "maintenance_responsible_id, maintenance_due_on";

    private final DatabaseAccess database;

    JdbcWardRepository(DatabaseAccess database) {
        this.database = database;
    }

    @Override
    public Optional<WardInfo> findWard(UUID wardId) {
        return database.jdbc().sql("SELECT id, name, is_active FROM hospital_wards WHERE id = ?").param(wardId)
            .query((row, rowNumber) -> new WardInfo(row.getObject("id", UUID.class), row.getString("name"),
                row.getBoolean("is_active")))
            .optional();
    }

    @Override
    public boolean wardNameTaken(String name, UUID exceptWardId) {
        return database.jdbc().sql("""
                SELECT EXISTS (SELECT 1 FROM hospital_wards
                               WHERE lower(name COLLATE "tr-TR-x-icu") = lower(CAST(? AS text) COLLATE "tr-TR-x-icu")
                                 AND id IS DISTINCT FROM ?)
                """).params(name, exceptWardId).query(Boolean.class).single();
    }

    @Override
    public UUID createWard(String name, AuthenticatedStaff actor) {
        database.bind(actor.accountId(), actor.sessionId());
        return database.jdbc().sql("INSERT INTO hospital_wards (name) VALUES (?) RETURNING id").param(name)
            .query(UUID.class).single();
    }

    @Override
    public void updateWard(UUID wardId, String name, boolean active, AuthenticatedStaff actor) {
        database.bind(actor.accountId(), actor.sessionId());
        try {
            database.jdbc().sql("UPDATE hospital_wards SET name = ?, is_active = ? WHERE id = ?")
                .params(name, active, wardId).update();
        } catch (DataAccessException failure) {
            throw translate(failure);
        }
    }

    @Override
    public Optional<BedInfo> findBed(UUID bedId) {
        return database.jdbc().sql("SELECT " + BED_COLUMNS + " FROM hospital_beds WHERE id = ?").param(bedId)
            .query(JdbcWardRepository::bed).optional();
    }

    @Override
    public boolean bedLabelTaken(UUID wardId, String label, UUID exceptBedId) {
        return database.jdbc().sql("""
                SELECT EXISTS (SELECT 1 FROM hospital_beds
                               WHERE ward_id = ? AND lower(label COLLATE "tr-TR-x-icu") = lower(CAST(? AS text) COLLATE "tr-TR-x-icu")
                                 AND id IS DISTINCT FROM ?)
                """).params(wardId, label, exceptBedId).query(Boolean.class).single();
    }

    @Override
    public UUID createBed(UUID wardId, String label, BedStatus status, String statusReason, AuthenticatedStaff actor) {
        database.bind(actor.accountId(), actor.sessionId());
        try {
            return database.jdbc().sql("""
                    INSERT INTO hospital_beds (ward_id, label, status, status_reason) VALUES (?, ?, ?, ?) RETURNING id
                    """).params(wardId, label, status.name(), statusReason).query(UUID.class).single();
        } catch (DataAccessException failure) {
            throw translate(failure);
        }
    }

    /**
     * Renames or relocates a bed. Runs inside the caller's transaction (WardAdministrationService is
     * {@code @Transactional}; {@link DatabaseAccess#bind} refuses to run without one), so the bed row, its map
     * element and the floor summaries change together or not at all.
     *
     * <p>When the ward changes, trigger {@code trg_25_hospital_beds_placement} (V22) clears the bed's room and
     * deletes its map element. The floors that showed the bed must also get a fresh {@code element_count} and a
     * new {@code version}; otherwise the old floor keeps counting a ghost bed and an editor holding the old map
     * could save it again without a version conflict.
     */
    @Override
    public boolean updateBed(UUID bedId, UUID wardId, String label, long version, AuthenticatedStaff actor) {
        database.bind(actor.accountId(), actor.sessionId());
        try {
            // Row lock: a concurrent move or map save of the same bed waits instead of interleaving.
            Optional<UUID> currentWard = database.jdbc()
                .sql("SELECT ward_id FROM hospital_beds WHERE id = ? AND version = ? FOR UPDATE")
                .params(bedId, version).query(UUID.class).optional();
            if (currentWard.isEmpty()) {
                return false;
            }
            List<UUID> mapFloors = currentWard.get().equals(wardId) ? List.of() : floorsShowingBed(bedId);
            boolean updated = database.jdbc().sql("""
                    UPDATE hospital_beds SET ward_id = ?, label = ?, version = version + 1 WHERE id = ? AND version = ?
                    """).params(wardId, label, bedId, version).update() == 1;
            if (updated) {
                refreshFloorSummaries(mapFloors);
            }
            return updated;
        } catch (DataAccessException failure) {
            throw translate(failure);
        }
    }

    /** Locks and returns the floors whose map shows the bed (at most one, uq_map_elements_bed). */
    private List<UUID> floorsShowingBed(UUID bedId) {
        return database.jdbc().sql("SELECT floor_id FROM facility_map_elements WHERE bed_id = ? FOR UPDATE")
            .param(bedId).query(UUID.class).list();
    }

    /** Recounts the map elements of floors that lost an element outside a layout save and bumps their version. */
    private void refreshFloorSummaries(List<UUID> floorIds) {
        if (floorIds.isEmpty()) {
            return;
        }
        database.jdbc().sql("""
                UPDATE hospital_floors f
                SET element_count = (SELECT count(*) FROM facility_map_elements e WHERE e.floor_id = f.id),
                    version = f.version + 1
                WHERE f.id = ANY (?)
                """).param(floorIds.toArray(UUID[]::new)).update();
    }

    @Override
    public void deleteBed(UUID bedId, AuthenticatedStaff actor) {
        database.bind(actor.accountId(), actor.sessionId());
        try {
            // ON DELETE CASCADE removes the bed's map element; the floor summary must follow it.
            List<UUID> mapFloors = floorsShowingBed(bedId);
            database.jdbc().sql("DELETE FROM hospital_beds WHERE id = ?").param(bedId).update();
            refreshFloorSummaries(mapFloors);
        } catch (DataAccessException failure) {
            if (PostgresErrors.hasSqlState(failure, PostgresErrors.FOREIGN_KEY_VIOLATION)) {
                throw InpatientProblems.bedHasHistory();
            }
            throw translate(failure);
        }
    }

    @Override
    public void changeStatus(UUID bedId, BedStatus status, String statusReason, UUID maintenanceResponsibleId,
            LocalDate maintenanceDueOn, AuthenticatedStaff actor) {
        database.bind(actor.accountId(), actor.sessionId());
        try {
            database.jdbc().sql("""
                    UPDATE hospital_beds SET status = ?, status_reason = ?, maintenance_responsible_id = ?,
                           maintenance_due_on = ?, version = version + 1
                    WHERE id = ?
                    """).params(status.name(), statusReason, maintenanceResponsibleId, maintenanceDueOn, bedId).update();
        } catch (DataAccessException failure) {
            throw translate(failure);
        }
    }

    @Override
    public List<CleaningItem> cleaningWorklist() {
        return database.jdbc().sql("""
                SELECT b.id, b.label, w.id AS ward_id, w.name AS ward_name, b.status_changed_at
                FROM hospital_beds b JOIN hospital_wards w ON w.id = b.ward_id
                WHERE b.status = 'CLEANING' AND w.is_active
                ORDER BY b.status_changed_at, w.name COLLATE "tr-TR-x-icu", b.label COLLATE "tr-TR-x-icu"
                """)
            .query((row, rowNumber) -> new CleaningItem(row.getObject("id", UUID.class), row.getString("label"),
                row.getObject("ward_id", UUID.class), row.getString("ward_name"),
                row.getObject("status_changed_at", OffsetDateTime.class).toInstant()))
            .list();
    }

    @Override
    public boolean isAssignableStaff(UUID staffMemberId) {
        return database.jdbc().sql("SELECT hms_is_active_staff(?)").param(staffMemberId).query(Boolean.class).single();
    }

    @Override
    public List<MaintenanceItem> maintenanceWorklist() {
        return database.jdbc().sql("""
                SELECT b.id, b.label, w.id AS ward_id, w.name AS ward_name, b.status_reason, b.status_changed_at,
                       b.maintenance_responsible_id, b.maintenance_due_on,
                       s.first_name || ' ' || s.last_name AS responsible_name, r.code AS responsible_role
                FROM hospital_beds b
                JOIN hospital_wards w ON w.id = b.ward_id
                LEFT JOIN staff_members s ON s.id = b.maintenance_responsible_id
                LEFT JOIN roles r ON r.id = s.role_id
                WHERE b.status = 'OUT_OF_SERVICE' AND w.is_active
                ORDER BY b.maintenance_due_on NULLS LAST, b.status_changed_at, w.name COLLATE "tr-TR-x-icu",
                         b.label COLLATE "tr-TR-x-icu"
                """)
            .query((row, rowNumber) -> new MaintenanceItem(row.getObject("id", UUID.class), row.getString("label"),
                row.getObject("ward_id", UUID.class), row.getString("ward_name"), row.getString("status_reason"),
                row.getObject("status_changed_at", OffsetDateTime.class).toInstant(),
                row.getObject("maintenance_responsible_id", UUID.class), row.getString("responsible_name"),
                row.getString("responsible_role"), row.getObject("maintenance_due_on", LocalDate.class)))
            .list();
    }

    @Override
    public List<StaffChoice> maintenanceStaff() {
        return database.jdbc().sql("""
                SELECT s.id, s.first_name || ' ' || s.last_name AS display_name, r.code AS role
                FROM staff_members s JOIN roles r ON r.id = s.role_id
                WHERE hms_is_active_staff(s.id)
                ORDER BY s.last_name COLLATE "tr-TR-x-icu", s.first_name COLLATE "tr-TR-x-icu", s.id
                """)
            .query((row, rowNumber) -> new StaffChoice(row.getObject("id", UUID.class), row.getString("display_name"),
                row.getString("role")))
            .list();
    }

    private static RuntimeException translate(DataAccessException failure) {
        if (PostgresErrors.violates(failure, "uq_hospital_bed_label")) {
            return new org.hmscommunity.common.web.RequestValidationException(List.of(new org.hmscommunity.common.web.FieldViolation(
                "label", "Unique", "is already used by another bed of this ward")));
        }
        return PostgresErrors.translate(failure).<RuntimeException>map(ex -> ex).orElse(failure);
    }

    private static BedInfo bed(ResultSet row, int rowNumber) throws SQLException {
        return new BedInfo(row.getObject("id", UUID.class), row.getObject("ward_id", UUID.class), row.getString("label"),
            BedStatus.valueOf(row.getString("status")), row.getString("status_reason"),
            row.getObject("status_changed_at", OffsetDateTime.class).toInstant(), row.getLong("version"),
            row.getObject("maintenance_responsible_id", UUID.class), row.getObject("maintenance_due_on", LocalDate.class));
    }
}
