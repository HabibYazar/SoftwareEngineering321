package org.hmscommunity.laboratory.api;

import com.fasterxml.jackson.annotation.JsonInclude;
import java.math.BigDecimal;
import java.time.Instant;
import java.util.UUID;
import org.hmscommunity.laboratory.application.LabFlag;
import org.hmscommunity.laboratory.application.LabOrder;

/**
 * OpenAPI {@code LabResult}. {@code id} is the request id: a request has at most one result. {@code resultValue} is
 * decimal text, as the contract has always described it.
 */
@JsonInclude(JsonInclude.Include.NON_NULL)
record LabResultResponse(UUID id, String resultValue, String unit, String note, Instant recordedAt, LabFlag flag,
        BigDecimal referenceLow, BigDecimal referenceHigh, String referenceRange, boolean outOfRange) {

    static LabResultResponse from(UUID orderId, LabOrder.Result result) {
        return new LabResultResponse(orderId, result.value().toPlainString(), result.unit(), result.note(),
            result.recordedAt(), result.flag(), result.referenceLow(), result.referenceHigh(),
            result.referenceLow().toPlainString() + "–" + result.referenceHigh().toPlainString() + " " + result.unit(),
            result.flag() != LabFlag.NORMAL);
    }
}
