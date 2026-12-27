package org.hmscommunity.laboratory.api;

import java.util.UUID;

/** OpenAPI {@code NewLabOrder}. */
record LabOrderRequest(UUID encounterId, String testCode) {
}
