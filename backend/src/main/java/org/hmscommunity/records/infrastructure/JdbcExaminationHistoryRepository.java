package org.hmscommunity.records.infrastructure;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;
import org.hmscommunity.common.persistence.DatabaseAccess;
import org.hmscommunity.outpatient.EncounterStatus;
import org.hmscommunity.records.application.ExaminationHistoryRepository;
import org.hmscommunity.records.application.ExaminationSummary;
import org.springframework.stereotype.Repository;

/**
 * US-18 (#141): hastanın geçmiş muayeneleri. Ziyaret tarihi randevunun başlangıcıdır (#304); geçmiş bir
 * randevu sonradan girildiğinde de doğru günde görünür ve liste bu tarihe göre yeniden eskiye sıralanır.
 */
@Repository
class JdbcExaminationHistoryRepository implements ExaminationHistoryRepository {

    private final DatabaseAccess database;

    JdbcExaminationHistoryRepository(DatabaseAccess database) {
        this.database = database;
    }

    @Override
    public List<ExaminationSummary> findByPatient(UUID patientId) {
        return database.jdbc().sql("""
                SELECT e.id AS encounter_id, e.appointment_id, e.patient_id, e.physician_id,
                       s.display_name AS physician_name, e.status, a.starts_at AS visit_date, e.started_at,
                       e.completed_at, n.diagnosis, n.icd10_code, (n.encounter_id IS NOT NULL) AS has_clinical_note
                FROM encounters e
                JOIN appointments a ON a.id = e.appointment_id
                JOIN staff_members s ON s.id = e.physician_id
                LEFT JOIN clinical_notes n ON n.encounter_id = e.id
                WHERE e.patient_id = ?
                ORDER BY a.starts_at DESC, e.started_at DESC, e.id DESC
                """)
            .param(patientId)
            .query(JdbcExaminationHistoryRepository::map)
            .list();
    }

    private static ExaminationSummary map(ResultSet row, int rowNumber) throws SQLException {
        OffsetDateTime completedAt = row.getObject("completed_at", OffsetDateTime.class);
        return new ExaminationSummary(
            row.getObject("encounter_id", UUID.class),
            row.getObject("appointment_id", UUID.class),
            row.getObject("patient_id", UUID.class),
            row.getObject("physician_id", UUID.class),
            row.getString("physician_name"),
            EncounterStatus.valueOf(row.getString("status")),
            row.getObject("visit_date", OffsetDateTime.class).toInstant(),
            row.getObject("started_at", OffsetDateTime.class).toInstant(),
            completedAt == null ? null : completedAt.toInstant(),
            row.getString("diagnosis"),
            row.getString("icd10_code"),
            row.getBoolean("has_clinical_note"));
    }
}
