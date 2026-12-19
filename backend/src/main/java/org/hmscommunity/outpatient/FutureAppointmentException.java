package org.hmscommunity.outpatient;

import org.hmscommunity.common.web.ApiException;
import org.springframework.http.HttpStatus;

/**
 * #304: randevunun günü (hastane saatiyle) bugünden sonra; muayene henüz başlatılamaz (HTTP 409). Bugünkü randevu
 * saatinden önce de, geçmiş randevu (kâğıt kayıttan geç giriş) her zaman başlatılabilir.
 */
public class FutureAppointmentException extends ApiException {

    public FutureAppointmentException() {
        super(HttpStatus.CONFLICT, "FUTURE_APPOINTMENT", "Appointment day has not come",
            "An appointment on a later day cannot be started yet.");
    }
}
