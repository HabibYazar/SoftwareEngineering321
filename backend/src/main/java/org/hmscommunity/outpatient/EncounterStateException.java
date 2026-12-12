package org.hmscommunity.outpatient;

import org.hmscommunity.common.web.ApiException;
import org.springframework.http.HttpStatus;

/** Randevu veya muayene durumu geçersiz bir geçişi engellediğinde (409 ENCOUNTER_STATE_CONFLICT). */
public class EncounterStateException extends ApiException {

    public EncounterStateException(String message) {
        super(HttpStatus.CONFLICT, "ENCOUNTER_STATE_CONFLICT", "Encounter state conflict", message);
    }
}
