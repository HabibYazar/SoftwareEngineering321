package org.hmscommunity.appointments.infrastructure;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.hmscommunity.appointments.application.ShiftRepository;
import org.hmscommunity.appointments.domain.ShiftType;
import org.hmscommunity.common.persistence.DatabaseAccess;
import org.hmscommunity.common.persistence.PostgresErrors;
import org.hmscommunity.security.AuthenticatedStaff;
import org.springframework.dao.DataAccessException;
import org.springframework.stereotype.Repository;

/** US-25 (#320): vardiyaları PostgreSQL'de yönetir (V20). Eşzamanlı çakışan yazmaları tetikleyicinin kilidi engeller. */
@Repository
class JdbcShiftRepository implements ShiftRepository {

    private static final String SELECT = """
            SELECT sh.id, sh.staff_member_id, s.display_name, sh.shift_type, sh.starts_at, sh.ends_at,
                   sh.duration_hours, sh.note, sh.version
            FROM physician_shifts sh JOIN staff_members s ON s.id = sh.staff_member_id
            """;

    private final DatabaseAccess database;

    JdbcShiftRepository(DatabaseAccess database) {
        this.database = database;
    }

    @Override
    public Optional<Boolean> isPhysicianCategory(UUID staffMemberId) {
        return database.jdbc().sql("SELECT r.is_physician FROM staff_members s JOIN roles r ON r.id = s.role_id WHERE s.id = ?")
            .param(staffMemberId).query(Boolean.class).optional();
    }

    @Override
    public boolean overlaps(UUID physicianId, Instant startsAt, Instant endsAt, UUID exceptShiftId) {
        return database.jdbc().sql("""
                SELECT EXISTS (SELECT 1 FROM physician_shifts
                               WHERE staff_member_id = ? AND starts_at < ? AND ? < ends_at AND id IS DISTINCT FROM ?)
                """).params(physicianId, utc(endsAt), utc(startsAt), exceptShiftId).query(Boolean.class).single();
    }

    @Override
    public List<PhysicianShift> find(UUID physicianId, Instant from, Instant to) {
        return database.jdbc().sql(SELECT + """
                WHERE (CAST(? AS uuid) IS NULL OR sh.staff_member_id = ?) AND sh.starts_at < ? AND sh.ends_at > ?
                ORDER BY sh.starts_at, s.display_name COLLATE "tr-TR-x-icu", sh.id
                """).params(physicianId, physicianId, utc(to), utc(from)).query(JdbcShiftRepository::map).list();
    }

    @Override
    public Optional<PhysicianShift> findById(UUID shiftId) {
        return database.jdbc().sql(SELECT + "WHERE sh.id = ?").param(shiftId).query(JdbcShiftRepository::map).optional();
    }

    @Override
    public UUID insert(PhysicianShift shift, AuthenticatedStaff actor) {
        database.bind(actor.accountId(), actor.sessionId());
        try {
            return database.jdbc().sql("""
                    INSERT INTO physician_shifts (staff_member_id, shift_type, starts_at, ends_at, note)
                    VALUES (?, ?, ?, ?, ?) RETURNING id
                    """).params(shift.physicianId(), shift.shiftType().name(), utc(shift.startsAt()), utc(shift.endsAt()),
                    shift.note())
                .query(UUID.class).single();
        } catch (DataAccessException failure) {
            throw PostgresErrors.translate(failure).<RuntimeException>map(ex -> ex).orElse(failure);
        }
    }

    @Override
    public boolean update(PhysicianShift shift, long version, AuthenticatedStaff actor) {
        database.bind(actor.accountId(), actor.sessionId());
        try {
            return database.jdbc().sql("""
                    UPDATE physician_shifts SET staff_member_id = ?, shift_type = ?, starts_at = ?, ends_at = ?, note = ?,
                                                version = version + 1
                    WHERE id = ? AND version = ?
                    """).params(shift.physicianId(), shift.shiftType().name(), utc(shift.startsAt()), utc(shift.endsAt()),
                    shift.note(), shift.id(), version)
                .update() == 1;
        } catch (DataAccessException failure) {
            throw PostgresErrors.translate(failure).<RuntimeException>map(ex -> ex).orElse(failure);
        }
    }

    @Override
    public void delete(UUID shiftId, AuthenticatedStaff actor) {
        database.bind(actor.accountId(), actor.sessionId());
        database.jdbc().sql("DELETE FROM physician_shifts WHERE id = ?").param(shiftId).update();
    }

    private static OffsetDateTime utc(Instant instant) {
        return instant.atOffset(ZoneOffset.UTC);
    }

    private static PhysicianShift map(ResultSet row, int rowNumber) throws SQLException {
        return new PhysicianShift(row.getObject("id", UUID.class), row.getObject("staff_member_id", UUID.class),
            row.getString("display_name"), ShiftType.valueOf(row.getString("shift_type")),
            row.getObject("starts_at", OffsetDateTime.class).toInstant(), row.getObject("ends_at", OffsetDateTime.class).toInstant(),
            row.getBigDecimal("duration_hours"), row.getString("note"), row.getLong("version"));
    }
}
