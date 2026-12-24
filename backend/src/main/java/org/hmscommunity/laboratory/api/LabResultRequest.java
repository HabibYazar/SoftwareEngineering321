package org.hmscommunity.laboratory.api;

import com.fasterxml.jackson.databind.JsonNode;

/**
 * OpenAPI {@code NewLabResult}. {@code resultValue} is accepted as decimal text or as a JSON number. Unit, range and
 * flag sent by a client are never stored: the database copies and computes them (V16).
 */
record LabResultRequest(JsonNode resultValue, String unit, String note) {

    String value() {
        if (resultValue == null || resultValue.isNull()) {
            return null;
        }
        return resultValue.isNumber() ? resultValue.decimalValue().toPlainString() : resultValue.asText();
    }
}
