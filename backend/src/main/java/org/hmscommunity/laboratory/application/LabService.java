package org.hmscommunity.laboratory.application;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import org.hmscommunity.common.web.FieldViolation;
import org.hmscommunity.common.web.RequestValidationException;
import org.hmscommunity.outpatient.EncounterDirectory;
import org.hmscommunity.outpatient.EncounterReference;
import org.hmscommunity.records.application.EncounterNotFoundException;
import org.hmscommunity.security.AuthenticatedStaff;
import org.hmscommunity.security.audit.AuditService;
import org.hmscommunity.security.audit.AuditService.AccessChannel;
import org.hmscommunity.security.audit.AuditService.MedicalRecordSection;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * US-19 to US-21 (#153): laboratory catalog, requests, worklist and results.
 *
 * <p>Permissions are checked twice: by the HTTP filter chain and by the V16 triggers. Who may request (only the
 * physician of an active examination), the duplicate rule, the COMPLETED transition and the LOW/NORMAL/HIGH flag
 * are decided by the database, so a value or flag sent by the client can never be stored.
 */
@Service
@Transactional
public class LabService {

    /** V16 {@code ck_lab_requests_value}: 0 &lt;= value &lt; 1 000 000 with at most four decimals. */
    static final BigDecimal MAX_VALUE = new BigDecimal("1000000");
    static final int MAX_SCALE = 4;
    static final int MAX_NOTE = 500;

    private final LabRepository lab;
    private final EncounterDirectory encounters;
    private final AuditService audit;

    public LabService(LabRepository lab, EncounterDirectory encounters, AuditService audit) {
        this.lab = lab;
        this.encounters = encounters;
        this.audit = audit;
    }

    @Transactional(readOnly = true)
    public List<LabTest> catalog() {
        return lab.catalog();
    }

    /** US-20: pending requests with patient and test. Every patient shown is recorded as viewed. */
    public List<LabOrder> worklist(AuthenticatedStaff actor) {
        List<LabOrder> pending = lab.pending();
        pending.stream().map(LabOrder::patientId).distinct()
            .forEach(patientId -> audit.patientRecordViewed(actor, patientId, AccessChannel.LAB_WORKLIST));
        return pending;
    }

    /** US-19/US-21: requests and results of one examination. */
    public List<LabOrder> byEncounter(UUID encounterId, AuthenticatedStaff actor) {
        EncounterReference encounter = encounters.find(encounterId).orElseThrow(EncounterNotFoundException::new);
        List<LabOrder> orders = lab.byEncounter(encounterId);
        audit.medicalRecordViewed(actor, encounterId, encounter.patientId(), MedicalRecordSection.LAB_RESULTS);
        return orders;
    }

    /** US-19: the physician requests a catalog test during the examination. */
    public LabOrder request(UUID encounterId, String testCode, AuthenticatedStaff actor) {
        List<FieldViolation> violations = new ArrayList<>();
        if (encounterId == null) {
            violations.add(new FieldViolation("encounterId", "NotNull", "must not be null"));
        }
        String code = testCode == null ? "" : testCode.trim();
        if (code.isEmpty()) {
            violations.add(new FieldViolation("testCode", "NotBlank", "must not be blank"));
        } else if (lab.test(code).isEmpty()) {
            violations.add(new FieldViolation("testCode", "UnknownTest", "must be a test of the laboratory catalog"));
        }
        throwIfAny(violations);
        EncounterReference encounter = encounters.find(encounterId).orElseThrow(EncounterNotFoundException::new);
        UUID id = lab.request(encounterId, encounter.patientId(), code, actor);
        return lab.find(id).orElseThrow(LabProblems::orderNotFound);
    }

    /**
     * US-20: enters the result of a pending request; the request becomes COMPLETED and the value is classified.
     *
     * @param resultValue decimal text (the contract also accepts a JSON number)
     * @param unit optional; when sent it must be the catalog unit of the requested test
     */
    public LabOrder enterResult(UUID orderId, String resultValue, String unit, String note, AuthenticatedStaff actor) {
        LabOrder order = lab.find(orderId).orElseThrow(LabProblems::orderNotFound);
        List<FieldViolation> violations = new ArrayList<>();
        BigDecimal value = value(resultValue, violations);
        if (unit != null && !unit.isBlank() && !unit.trim().equals(order.test().unit())) {
            violations.add(new FieldViolation("unit", "Mismatch", "must be the catalog unit " + order.test().unit()));
        }
        String text = note == null || note.isBlank() ? null : note.trim();
        if (text != null && text.length() > MAX_NOTE) {
            violations.add(new FieldViolation("note", "Size", "must be at most " + MAX_NOTE + " characters"));
        }
        throwIfAny(violations);
        if (order.status() != LabOrderStatus.REQUESTED) {
            throw LabProblems.alreadyCompleted();
        }
        if (!lab.enterResult(orderId, value, text, actor)) {
            // A concurrent entry won the row lock first.
            throw LabProblems.alreadyCompleted();
        }
        return lab.find(orderId).orElseThrow(LabProblems::orderNotFound);
    }

    /** US-21: the entered result of one request. */
    public LabOrder result(UUID orderId, AuthenticatedStaff actor) {
        LabOrder order = lab.find(orderId).orElseThrow(LabProblems::orderNotFound);
        if (order.result() == null) {
            throw LabProblems.resultNotAvailable();
        }
        audit.medicalRecordViewed(actor, orderId, order.patientId(), MedicalRecordSection.LAB_RESULTS);
        return order;
    }

    private static BigDecimal value(String text, List<FieldViolation> violations) {
        if (text == null || text.isBlank()) {
            violations.add(new FieldViolation("resultValue", "NotNull", "must not be null"));
            return null;
        }
        BigDecimal value;
        try {
            value = new BigDecimal(text.trim());
        } catch (NumberFormatException notANumber) {
            violations.add(new FieldViolation("resultValue", "Numeric", "must be a decimal number"));
            return null;
        }
        if (value.signum() < 0) {
            violations.add(new FieldViolation("resultValue", "Min", "must not be negative"));
        } else if (value.compareTo(MAX_VALUE) >= 0) {
            violations.add(new FieldViolation("resultValue", "Max", "must be less than " + MAX_VALUE.toPlainString()));
        } else if (Math.max(value.stripTrailingZeros().scale(), 0) > MAX_SCALE) {
            violations.add(new FieldViolation("resultValue", "Scale", "must have at most " + MAX_SCALE + " decimals"));
        }
        return value.signum() == 0 ? BigDecimal.ZERO : value.stripTrailingZeros();
    }

    private static void throwIfAny(List<FieldViolation> violations) {
        if (!violations.isEmpty()) {
            throw new RequestValidationException(violations);
        }
    }
}
