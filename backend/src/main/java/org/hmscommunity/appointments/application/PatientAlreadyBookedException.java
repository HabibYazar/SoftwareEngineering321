package org.hmscommunity.appointments.application;

import org.hmscommunity.common.web.ApiException;
import org.springframework.http.HttpStatus;

/**
 * #305 (V17): hastanın aynı başlangıç saatinde, başka bir doktorla da olsa, iptal edilmemiş başka bir randevusu
 * var (HTTP 409). Doktorun kendi dolu slotu ayrı koddur ({@link SlotUnavailableException}).
 */
public class PatientAlreadyBookedException extends ApiException {

    public PatientAlreadyBookedException() {
        super(HttpStatus.CONFLICT, "PATIENT_ALREADY_BOOKED", "Patient already booked",
            "The patient already has an appointment at this time.");
    }
}
