package org.hmscommunity.patients.application;

import org.hmscommunity.common.web.ApiException;
import org.springframework.http.HttpStatus;

/** US-08: the patient was saved by someone else after this client read it (HTTP 409). */
public class PatientVersionConflictException extends ApiException {

    public PatientVersionConflictException() {
        super(HttpStatus.CONFLICT, "PATIENT_VERSION_CONFLICT", "Patient was modified",
            "This patient was changed by another user. Reload the record before saving.");
    }
}
