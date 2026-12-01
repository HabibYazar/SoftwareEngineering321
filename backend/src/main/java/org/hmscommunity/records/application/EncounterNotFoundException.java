package org.hmscommunity.records.application;

import org.hmscommunity.common.web.ApiException;
import org.springframework.http.HttpStatus;

public class EncounterNotFoundException extends ApiException {

    public EncounterNotFoundException() {
        super(HttpStatus.NOT_FOUND, "ENCOUNTER_NOT_FOUND", "Encounter not found", "No examination exists with this identifier.");
    }
}
