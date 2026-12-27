package org.hmscommunity.laboratory.application;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.UUID;

/**
 * A laboratory request and, once entered, its result (V16 {@code lab_requests}).
 *
 * @param requestedBy display name of the physician whose examination requested the test
 * @param result {@code null} while the request is pending
 */
public record LabOrder(UUID id, UUID encounterId, UUID patientId, String patientName, LabTest test, LabOrderStatus status,
        Instant requestedAt, String requestedBy, Result result) {

    /**
     * Unit and reference range are the values copied from the catalog when the result was entered; the flag was
     * computed by the database at that moment.
     */
    public record Result(BigDecimal value, String note, LabFlag flag, String unit, BigDecimal referenceLow,
            BigDecimal referenceHigh, Instant recordedAt) {
    }
}
