package org.hmscommunity.appointments.application;

import org.hmscommunity.common.web.ApiException;
import org.springframework.http.HttpStatus;

/** Doktor yok ya da randevu verilemiyor (dizinde listelenmiyor) (HTTP 404). */
public class ClinicianNotFoundException extends ApiException {

    public ClinicianNotFoundException() {
        super(HttpStatus.NOT_FOUND, "CLINICIAN_NOT_FOUND", "Clinician not found",
            "No bookable clinician exists with this id.");
    }
}
