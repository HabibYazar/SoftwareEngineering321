package org.hmscommunity.records.infrastructure;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.OffsetDateTime;
import java.util.Optional;
import java.util.UUID;
import org.hmscommunity.common.persistence.DatabaseAccess;
import org.hmscommunity.common.persistence.PostgresErrors;
import org.hmscommunity.records.application.ClinicalNoteRepository;
import org.hmscommunity.records.application.RecordLockedException;
import org.hmscommunity.records.domain.ClinicalNote;
import org.hmscommunity.security.AuthenticatedStaff;
import org.springframework.dao.DataAccessException;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;

/** US-17.1: muayene notlarını PostgreSQL'de saklar (V8). */
@Repository
class JdbcClinicalNoteRepository implements ClinicalNoteRepository {

    private static final String COLUMNS = "encounter_id, patient_id, complaint, findings, diagnosis, icd10_code, updated_at";

    private final DatabaseAccess database;

    JdbcClinicalNoteRepository(DatabaseAccess database) {
        this.database = database;
    }

    @Override
    public Optional<ClinicalNote> find(UUID encounterId) {
        return database.jdbc().sql("SELECT " + COLUMNS + " FROM clinical_notes WHERE encounter_id = ?")
            .param(encounterId)
            .query(JdbcClinicalNoteRepository::map)
            .optional();
    }

    @Override
    @Transactional
    public ClinicalNote save(ClinicalNote note, AuthenticatedStaff actor) {
        database.bind(actor.accountId(), actor.sessionId());
        try {
            return database.jdbc().sql("INSERT INTO clinical_notes (encounter_id, patient_id, complaint, findings, diagnosis, icd10_code) "
                    + "VALUES (?, ?, ?, ?, ?, ?) "
                    + "ON CONFLICT (encounter_id) DO UPDATE SET complaint = EXCLUDED.complaint, findings = EXCLUDED.findings, "
                    + "diagnosis = EXCLUDED.diagnosis, icd10_code = EXCLUDED.icd10_code, version = clinical_notes.version + 1 "
                    + "RETURNING " + COLUMNS)
                .params(note.encounterId(), note.patientId(), note.complaint(), note.findings(), note.diagnosis(),
                    note.icd10Code())
                .query(JdbcClinicalNoteRepository::map)
                .single();
        } catch (DataAccessException failure) {
            if (PostgresErrors.hasSqlState(failure, PostgresErrors.RECORD_LOCKED)) {
                throw new RecordLockedException();
            }
            throw failure;
        }
    }

    private static ClinicalNote map(ResultSet row, int rowNumber) throws SQLException {
        return new ClinicalNote(row.getObject("encounter_id", UUID.class), row.getObject("patient_id", UUID.class),
            row.getString("complaint"), row.getString("findings"), row.getString("diagnosis"), row.getString("icd10_code"),
            row.getObject("updated_at", OffsetDateTime.class).toInstant());
    }
}
