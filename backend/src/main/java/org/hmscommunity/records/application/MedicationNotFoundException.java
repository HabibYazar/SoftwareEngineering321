package org.hmscommunity.records.application;

import org.hmscommunity.common.web.ApiException;
import org.springframework.http.HttpStatus;

public class MedicationNotFoundException extends ApiException {

    public MedicationNotFoundException() {
        super(HttpStatus.NOT_FOUND, "MEDICATION_NOT_FOUND", "Medication not found",
            "This patient has no medication with this identifier.");
    }
}
