package org.hmscommunity.inpatient.infrastructure;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.hmscommunity.common.persistence.DatabaseAccess;
import org.hmscommunity.common.persistence.PostgresErrors;
import org.hmscommunity.inpatient.application.AdmissionRepository;
import org.hmscommunity.inpatient.application.InpatientProblems;
import org.hmscommunity.security.AuthenticatedStaff;
import org.springframework.dao.DataAccessException;
import org.springframework.stereotype.Repository;

/** US-23 (#299): yatışları PostgreSQL'de tutar (V18, V19). Eşzamanlılık yatak satır kilidi ve kısmi UNIQUE indekslerdedir. */
@Repository
class JdbcAdmissionRepository implements AdmissionRepository {

    private static final String SELECT = """
            SELECT a.id, a.patient_id, p.first_name || ' ' || p.last_name AS patient_name, w.id AS ward_id,
                   w.name AS ward_name, b.id AS bed_id, b.label AS bed_label, a.admitted_at,
                   sa.display_name AS admitted_by, a.discharged_at, sd.display_name AS discharged_by
            FROM admissions a
            JOIN patients p ON p.id = a.patient_id
            JOIN hospital_beds b ON b.id = a.bed_id
            JOIN hospital_wards w ON w.id = b.ward_id
            JOIN staff_members sa ON sa.id = a.admitted_by
            LEFT JOIN staff_members sd ON sd.id = a.discharged_by
            """;

    private final DatabaseAccess database;

    JdbcAdmissionRepository(DatabaseAccess database) {
        this.database = database;
    }

    @Override
    public List<Admission> openAdmissions() {
        return database.jdbc().sql(SELECT + """
                WHERE a.discharged_at IS NULL
                ORDER BY w.name COLLATE "tr-TR-x-icu", b.label COLLATE "tr-TR-x-icu", a.id
                """).query(JdbcAdmissionRepository::map).list();
    }

    @Override
    public Optional<Admission> find(UUID admissionId) {
        return database.jdbc().sql(SELECT + "WHERE a.id = ?").param(admissionId).query(JdbcAdmissionRepository::map).optional();
    }

    @Override
    public boolean bedExists(UUID bedId) {
        return database.jdbc().sql("SELECT EXISTS (SELECT 1 FROM hospital_beds WHERE id = ?)").param(bedId)
            .query(Boolean.class).single();
    }

    @Override
    public UUID admit(UUID patientId, UUID bedId, AuthenticatedStaff actor) {
        database.bind(actor.accountId(), actor.sessionId());
        try {
            // Zaman ve personeli tetikleyici yazar; burada verilen değerler yalnızca NOT NULL kısıtını karşılar.
            return database.jdbc().sql("""
                    INSERT INTO admissions (patient_id, bed_id, admitted_by)
                    VALUES (?, ?, (SELECT hms_actor_staff_member_id()))
                    RETURNING id
                    """).params(patientId, bedId).query(UUID.class).single();
        } catch (DataAccessException failure) {
            if (PostgresErrors.violates(failure, "uq_admissions_active_bed")) {
                throw InpatientProblems.bedNotAvailable();
            }
            if (PostgresErrors.violates(failure, "uq_admissions_active_patient")) {
                throw InpatientProblems.admissionStateConflict("The patient is already admitted.");
            }
            throw PostgresErrors.translate(failure).<RuntimeException>map(ex -> ex).orElse(failure);
        }
    }

    @Override
    public void discharge(UUID admissionId, AuthenticatedStaff actor) {
        database.bind(actor.accountId(), actor.sessionId());
        try {
            database.jdbc().sql("""
                    UPDATE admissions SET discharged_at = now(), discharged_by = (SELECT hms_actor_staff_member_id()),
                                          version = version + 1
                    WHERE id = ?
                    """).param(admissionId).update();
        } catch (DataAccessException failure) {
            throw PostgresErrors.translate(failure).<RuntimeException>map(ex -> ex).orElse(failure);
        }
    }

    private static Admission map(ResultSet row, int rowNumber) throws SQLException {
        OffsetDateTime discharged = row.getObject("discharged_at", OffsetDateTime.class);
        return new Admission(row.getObject("id", UUID.class), row.getObject("patient_id", UUID.class),
            row.getString("patient_name"), row.getObject("ward_id", UUID.class), row.getString("ward_name"),
            row.getObject("bed_id", UUID.class), row.getString("bed_label"),
            row.getObject("admitted_at", OffsetDateTime.class).toInstant(), row.getString("admitted_by"),
            discharged == null ? null : discharged.toInstant(), row.getString("discharged_by"));
    }
}
