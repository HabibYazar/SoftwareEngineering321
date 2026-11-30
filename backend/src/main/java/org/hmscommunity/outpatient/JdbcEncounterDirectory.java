package org.hmscommunity.outpatient;

import java.util.Optional;
import java.util.UUID;
import org.hmscommunity.common.persistence.DatabaseAccess;
import org.springframework.stereotype.Repository;

/** {@link EncounterDirectory} için PostgreSQL uygulaması. */
@Repository
class JdbcEncounterDirectory implements EncounterDirectory {

    private final DatabaseAccess database;

    JdbcEncounterDirectory(DatabaseAccess database) {
        this.database = database;
    }

    @Override
    public Optional<EncounterReference> find(UUID encounterId) {
        return database.jdbc().sql("""
                SELECT e.id, e.appointment_id, e.patient_id, e.physician_id,
                       e.status = 'IN_EXAMINATION' AND a.status = 'IN_EXAMINATION' AS active
                FROM encounters e
                JOIN appointments a ON a.id = e.appointment_id
                WHERE e.id = ?
                """)
            .param(encounterId)
            .query((row, rowNumber) -> new EncounterReference(row.getObject("id", UUID.class),
                row.getObject("appointment_id", UUID.class), row.getObject("patient_id", UUID.class),
                row.getObject("physician_id", UUID.class), row.getBoolean("active")))
            .optional();
    }
}
