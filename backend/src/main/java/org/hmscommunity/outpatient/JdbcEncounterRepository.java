package org.hmscommunity.outpatient;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.Optional;
import java.util.UUID;
import org.hmscommunity.appointments.application.AppointmentNotFoundException;
import org.hmscommunity.common.persistence.DatabaseAccess;
import org.hmscommunity.common.persistence.PostgresErrors;
import org.hmscommunity.records.application.EncounterNotFoundException;
import org.hmscommunity.security.AuthenticatedStaff;
import org.springframework.dao.DataAccessException;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;

/** US-15 (#108): muayeneleri ve bağlı randevu durum geçişlerini tek işlemde PostgreSQL'de yönetir (V8, V13). */
@Repository
class JdbcEncounterRepository implements EncounterRepository {

    private static final String COLUMNS =
        "id, appointment_id, patient_id, physician_id, status, started_at, completed_at";

    private final DatabaseAccess database;

    JdbcEncounterRepository(DatabaseAccess database) {
        this.database = database;
    }

    @Override
    public Optional<Encounter> findById(UUID encounterId) {
        return database.jdbc().sql("SELECT " + COLUMNS + " FROM encounters WHERE id = ?")
            .param(encounterId)
            .query(JdbcEncounterRepository::map)
            .optional();
    }

    @Override
    @Transactional
    public Encounter start(UUID appointmentId, UUID patientId, UUID physicianId, Instant startedAt,
            AuthenticatedStaff actor) {
        database.bind(actor.accountId(), actor.sessionId());
        try {
            // V8 kilit sırası: önce appointments satırı kilitlenir.
            String status = database.jdbc().sql("SELECT status FROM appointments WHERE id = ? FOR UPDATE")
                .param(appointmentId)
                .query(String.class)
                .optional()
                .orElseThrow(AppointmentNotFoundException::new);
            if (!"SCHEDULED".equals(status) && !"WAITING".equals(status)) {
                throw new EncounterStateException("Only a scheduled appointment can start an examination.");
            }
            database.jdbc().sql("UPDATE appointments SET status = 'IN_EXAMINATION', version = version + 1 WHERE id = ?")
                .param(appointmentId)
                .update();
            return database.jdbc().sql("INSERT INTO encounters (id, appointment_id, patient_id, physician_id, status, started_at) "
                    + "VALUES (?, ?, ?, ?, 'IN_EXAMINATION', ?) RETURNING " + COLUMNS)
                .params(UUID.randomUUID(), appointmentId, patientId, physicianId, OffsetDateTime.ofInstant(startedAt, ZoneOffset.UTC))
                .query(JdbcEncounterRepository::map)
                .single();
        } catch (DataAccessException failure) {
            throw PostgresErrors.translate(failure).<RuntimeException>map(ex -> ex).orElse(failure);
        }
    }

    @Override
    @Transactional
    public Encounter complete(UUID encounterId, Instant completedAt, AuthenticatedStaff actor) {
        database.bind(actor.accountId(), actor.sessionId());
        try {
            UUID appointmentId = database.jdbc().sql("SELECT appointment_id FROM encounters WHERE id = ?")
                .param(encounterId)
                .query(UUID.class)
                .optional()
                .orElseThrow(EncounterNotFoundException::new);
            // V8 kilit sırası: önce appointments, sonra encounters.
            database.jdbc().sql("SELECT id FROM appointments WHERE id = ? FOR UPDATE")
                .param(appointmentId)
                .query(UUID.class)
                .single();
            String status = database.jdbc().sql("SELECT status FROM encounters WHERE id = ? FOR UPDATE")
                .param(encounterId)
                .query(String.class)
                .single();
            if (!"IN_EXAMINATION".equals(status)) {
                throw new EncounterStateException("Only an active examination can be completed.");
            }
            // #302: not kaydı randevuyu FOR SHARE kilitlediği için bu sorgu, devam eden bir not kaydının
            // commit edilmiş halini görür; tamamlama ile not kaydı sıraya girer.
            boolean diagnosed = database.jdbc().sql("""
                    SELECT EXISTS (SELECT 1 FROM clinical_notes WHERE encounter_id = ? AND btrim(diagnosis) <> '')
                    """)
                .param(encounterId)
                .query(Boolean.class)
                .single();
            if (!diagnosed) {
                throw new DiagnosisRequiredException();
            }
            database.jdbc().sql("UPDATE appointments SET status = 'COMPLETED', version = version + 1 WHERE id = ?")
                .param(appointmentId)
                .update();
            return database.jdbc().sql("UPDATE encounters SET status = 'COMPLETED', completed_at = ?, version = version + 1 "
                    + "WHERE id = ? RETURNING " + COLUMNS)
                .params(OffsetDateTime.ofInstant(completedAt, ZoneOffset.UTC), encounterId)
                .query(JdbcEncounterRepository::map)
                .single();
        } catch (DataAccessException failure) {
            throw PostgresErrors.translate(failure).<RuntimeException>map(ex -> ex).orElse(failure);
        }
    }

    private static Encounter map(ResultSet row, int rowNumber) throws SQLException {
        OffsetDateTime completedAt = row.getObject("completed_at", OffsetDateTime.class);
        return new Encounter(
            row.getObject("id", UUID.class),
            row.getObject("appointment_id", UUID.class),
            row.getObject("patient_id", UUID.class),
            row.getObject("physician_id", UUID.class),
            EncounterStatus.valueOf(row.getString("status")),
            row.getObject("started_at", OffsetDateTime.class).toInstant(),
            completedAt == null ? null : completedAt.toInstant());
    }
}
