package org.hmscommunity.appointments.application;

import org.hmscommunity.common.web.ApiException;
import org.springframework.http.HttpStatus;

/** İstenen randevu bulunamadı (HTTP 404). */
public class AppointmentNotFoundException extends ApiException {

    public AppointmentNotFoundException() {
        super(HttpStatus.NOT_FOUND, "APPOINTMENT_NOT_FOUND", "Appointment not found",
            "No appointment exists with this id.");
    }
}
