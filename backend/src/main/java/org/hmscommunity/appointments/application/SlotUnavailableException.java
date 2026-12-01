package org.hmscommunity.appointments.application;

import org.hmscommunity.common.web.ApiException;
import org.springframework.http.HttpStatus;

/** US-11: doktorun bu slotunda iptal edilmemiş başka bir randevu var (HTTP 409). */
public class SlotUnavailableException extends ApiException {

    public SlotUnavailableException() {
        super(HttpStatus.CONFLICT, "SLOT_UNAVAILABLE", "Appointment conflict",
            "This time interval overlaps an active appointment.");
    }
}
