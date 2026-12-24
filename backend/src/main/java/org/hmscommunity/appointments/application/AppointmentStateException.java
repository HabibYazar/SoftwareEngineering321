package org.hmscommunity.appointments.application;

import org.hmscommunity.appointments.domain.AppointmentStatus;
import org.hmscommunity.common.web.ApiException;
import org.springframework.http.HttpStatus;

/** Randevunun durumu işleme izin vermiyor; ör. tamamlanmış randevu iptal edilemez (HTTP 409). */
public class AppointmentStateException extends ApiException {

    public AppointmentStateException(AppointmentStatus status) {
        super(HttpStatus.CONFLICT, "APPOINTMENT_STATE_CONFLICT", "Appointment state conflict",
            "An appointment with status " + status + " cannot be changed.");
    }

    /** The status allows the operation, but not at this time (e.g. No-Show before the start time). */
    public AppointmentStateException(String detail) {
        super(HttpStatus.CONFLICT, "APPOINTMENT_STATE_CONFLICT", "Appointment state conflict", detail);
    }
}
