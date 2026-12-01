package org.hmscommunity.records.application;

import org.hmscommunity.common.web.ApiException;
import org.springframework.http.HttpStatus;

public class ClinicalNoteNotFoundException extends ApiException {

    public ClinicalNoteNotFoundException() {
        super(HttpStatus.NOT_FOUND, "CLINICAL_NOTE_NOT_FOUND", "Clinical note not found",
            "No note has been recorded for this examination yet.");
    }
}
