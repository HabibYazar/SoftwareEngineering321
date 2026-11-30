package org.hmscommunity.records.infrastructure;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.LocalDate;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.hmscommunity.common.persistence.DatabaseAccess;
import org.hmscommunity.records.application.MedicationRepository;
import org.hmscommunity.records.domain.Medication;
import org.hmscommunity.security.AuthenticatedStaff;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;

/** US-17.3: ilaçları PostgreSQL'de saklar (V9 patient_medications). */
@Repository
class JdbcMedicationRepository implements MedicationRepository {

    private static final String COLUMNS = "id, patient_id, name, dosage, start_date, end_date, notes, version";

    private final DatabaseAccess database;

    JdbcMedicationRepository(DatabaseAccess database) {
        this.database = database;
    }

    @Override
    public List<Medication> findByPatient(UUID patientId) {
        return database.jdbc().sql("SELECT " + COLUMNS + " FROM patient_medications WHERE patient_id = ? "
                + "ORDER BY start_date DESC, name COLLATE \"tr-TR-x-icu\", id")
            .param(patientId).query(JdbcMedicationRepository::map).list();
    }

    @Override
    public Optional<Medication> find(UUID patientId, UUID medicationId) {
        return database.jdbc().sql("SELECT " + COLUMNS + " FROM patient_medications WHERE patient_id = ? AND id = ?")
            .params(patientId, medicationId).query(JdbcMedicationRepository::map).optional();
    }

    @Override
    @Transactional
    public Medication insert(Medication medication, AuthenticatedStaff actor) {
        database.bind(actor.accountId(), actor.sessionId());
        return database.jdbc().sql("INSERT INTO patient_medications (id, patient_id, name, dosage, start_date, end_date, notes) "
                + "VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING " + COLUMNS)
            .params(medication.id(), medication.patientId(), medication.name(), medication.dosage(), medication.startDate(),
                medication.endDate(), medication.notes())
            .query(JdbcMedicationRepository::map).single();
    }

    @Override
    @Transactional
    public Optional<Medication> update(Medication medication, AuthenticatedStaff actor) {
        database.bind(actor.accountId(), actor.sessionId());
        return database.jdbc().sql("UPDATE patient_medications SET name = ?, dosage = ?, start_date = ?, end_date = ?, notes = ?, "
                + "version = version + 1 WHERE patient_id = ? AND id = ? AND version = ? RETURNING " + COLUMNS)
            .params(medication.name(), medication.dosage(), medication.startDate(), medication.endDate(), medication.notes(),
                medication.patientId(), medication.id(), medication.version())
            .query(JdbcMedicationRepository::map).optional();
    }

    private static Medication map(ResultSet row, int rowNumber) throws SQLException {
        return new Medication(row.getObject("id", UUID.class), row.getObject("patient_id", UUID.class), row.getString("name"),
            row.getString("dosage"), row.getObject("start_date", LocalDate.class), row.getObject("end_date", LocalDate.class),
            row.getString("notes"), row.getLong("version"));
    }
}
