package org.hmscommunity.laboratory.api;

import com.fasterxml.jackson.annotation.JsonInclude;
import java.time.Instant;
import java.util.UUID;
import org.hmscommunity.laboratory.application.LabOrder;
import org.hmscommunity.laboratory.application.LabOrderStatus;

/** OpenAPI {@code LabOrder}: the request, the patient and test it concerns and, once entered, its result. */
@JsonInclude(JsonInclude.Include.NON_NULL)
record LabOrderResponse(UUID id, UUID encounterId, String testCode, LabOrderStatus status, UUID patientId,
        String patientName, LabTestResponse test, Instant requestedAt, String requestedBy, LabResultResponse result) {

    static LabOrderResponse from(LabOrder order) {
        return new LabOrderResponse(order.id(), order.encounterId(), order.test().code(), order.status(), order.patientId(),
            order.patientName(), LabTestResponse.from(order.test()), order.requestedAt(), order.requestedBy(),
            order.result() == null ? null : LabResultResponse.from(order.id(), order.result()));
    }
}
