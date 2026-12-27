package org.hmscommunity.laboratory.infrastructure;

import java.math.BigDecimal;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.hmscommunity.common.persistence.DatabaseAccess;
import org.hmscommunity.laboratory.application.LabFlag;
import org.hmscommunity.laboratory.application.LabOrder;
import org.hmscommunity.laboratory.application.LabOrderStatus;
import org.hmscommunity.laboratory.application.LabRepository;
import org.hmscommunity.laboratory.application.LabTest;
import org.hmscommunity.security.AuthenticatedStaff;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;

/**
 * #153: reads and writes the V16 laboratory tables. All values are bound parameters. Writes bind the actor first so
 * the V16 triggers can check the permission, the assigned physician and record the audit event.
 */
@Repository
class JdbcLabRepository implements LabRepository {

    private static final String TEST_COLUMNS = "t.code, t.name_en, t.name_tr, t.unit, t.reference_low, t.reference_high";

    private static final String ORDER_SELECT = """
            SELECT r.id, r.encounter_id, r.patient_id, p.first_name || ' ' || p.last_name AS patient_name,
                   r.status, r.created_at, s.display_name AS requested_by,
                   r.result_value, r.result_note, r.result_flag, r.unit AS result_unit,
                   r.reference_low AS result_low, r.reference_high AS result_high, r.completed_at,
                   t.code, t.name_en, t.name_tr, t.unit, t.reference_low, t.reference_high
            FROM lab_requests r
            JOIN lab_tests t ON t.code = r.test_code
            JOIN patients p ON p.id = r.patient_id
            JOIN encounters e ON e.id = r.encounter_id
            JOIN staff_members s ON s.id = e.physician_id
            """;

    private final DatabaseAccess database;

    JdbcLabRepository(DatabaseAccess database) {
        this.database = database;
    }

    @Override
    public List<LabTest> catalog() {
        return database.jdbc().sql("SELECT " + TEST_COLUMNS + " FROM lab_tests t ORDER BY t.sort_order, t.code")
            .query(JdbcLabRepository::test).list();
    }

    @Override
    public Optional<LabTest> test(String code) {
        return database.jdbc().sql("SELECT " + TEST_COLUMNS + " FROM lab_tests t WHERE t.code = ?")
            .param(code).query(JdbcLabRepository::test).optional();
    }

    @Override
    public List<LabOrder> pending() {
        return database.jdbc().sql(ORDER_SELECT + " WHERE r.status = 'REQUESTED' ORDER BY r.created_at, r.id")
            .query(JdbcLabRepository::order).list();
    }

    @Override
    public List<LabOrder> byEncounter(UUID encounterId) {
        return database.jdbc().sql(ORDER_SELECT + " WHERE r.encounter_id = ? ORDER BY r.created_at, t.sort_order, r.id")
            .param(encounterId).query(JdbcLabRepository::order).list();
    }

    @Override
    public Optional<LabOrder> find(UUID orderId) {
        return database.jdbc().sql(ORDER_SELECT + " WHERE r.id = ?")
            .param(orderId).query(JdbcLabRepository::order).optional();
    }

    @Override
    @Transactional
    public UUID request(UUID encounterId, UUID patientId, String testCode, AuthenticatedStaff actor) {
        database.bind(actor.accountId(), actor.sessionId());
        return database.jdbc().sql("INSERT INTO lab_requests (encounter_id, patient_id, test_code) VALUES (?, ?, ?) RETURNING id")
            .params(encounterId, patientId, testCode)
            .query((row, rowNumber) -> row.getObject("id", UUID.class)).single();
    }

    @Override
    @Transactional
    public boolean enterResult(UUID orderId, BigDecimal value, String note, AuthenticatedStaff actor) {
        database.bind(actor.accountId(), actor.sessionId());
        // The status condition makes a concurrent second entry update nothing once the first one committed.
        return database.jdbc().sql("UPDATE lab_requests SET result_value = ?, result_note = ?, version = version + 1 "
                + "WHERE id = ? AND status = 'REQUESTED'")
            .params(value, note, orderId).update() == 1;
    }

    private static LabTest test(ResultSet row, int rowNumber) throws SQLException {
        return new LabTest(row.getString("code"), row.getString("name_en"), row.getString("name_tr"), row.getString("unit"),
            row.getBigDecimal("reference_low"), row.getBigDecimal("reference_high"));
    }

    private static LabOrder order(ResultSet row, int rowNumber) throws SQLException {
        LabOrderStatus status = LabOrderStatus.valueOf(row.getString("status"));
        LabOrder.Result result = status == LabOrderStatus.COMPLETED
            ? new LabOrder.Result(row.getBigDecimal("result_value"), row.getString("result_note"),
                LabFlag.valueOf(row.getString("result_flag")), row.getString("result_unit"), row.getBigDecimal("result_low"),
                row.getBigDecimal("result_high"), instant(row, "completed_at"))
            : null;
        return new LabOrder(row.getObject("id", UUID.class), row.getObject("encounter_id", UUID.class),
            row.getObject("patient_id", UUID.class), row.getString("patient_name"), test(row, rowNumber), status,
            instant(row, "created_at"), row.getString("requested_by"), result);
    }

    private static Instant instant(ResultSet row, String column) throws SQLException {
        OffsetDateTime value = row.getObject(column, OffsetDateTime.class);
        return value == null ? null : value.toInstant();
    }
}
