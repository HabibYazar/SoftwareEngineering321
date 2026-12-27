package org.hmscommunity.laboratory.api;

import java.math.BigDecimal;
import org.hmscommunity.laboratory.application.LabTest;

/** A catalog test with its English and Turkish names and closed reference range. */
record LabTestResponse(String code, String name, String nameTr, String unit, BigDecimal referenceLow,
        BigDecimal referenceHigh) {

    static LabTestResponse from(LabTest test) {
        return new LabTestResponse(test.code(), test.name(), test.nameTr(), test.unit(), test.referenceLow(),
            test.referenceHigh());
    }
}
