package org.hmscommunity.laboratory.application;

import java.math.BigDecimal;

/** An approved catalog test (V16 {@code lab_tests}). The reference range is closed: a value on a limit is NORMAL. */
public record LabTest(String code, String name, String nameTr, String unit, BigDecimal referenceLow,
        BigDecimal referenceHigh) {
}
