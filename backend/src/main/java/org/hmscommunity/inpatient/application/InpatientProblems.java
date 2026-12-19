package org.hmscommunity.inpatient.application;

import org.hmscommunity.common.web.ApiException;
import org.springframework.http.HttpStatus;

/** Yatan hasta modülünün iş hataları (OpenAPI {@code Problem.code}). Mesajlar hasta bilgisi içermez. */
public final class InpatientProblems {

    private InpatientProblems() {
    }

    public static ApiException wardNotFound() {
        return new ApiException(HttpStatus.NOT_FOUND, "WARD_NOT_FOUND", "Ward not found", "No ward exists with this id.");
    }

    public static ApiException bedNotFound() {
        return new ApiException(HttpStatus.NOT_FOUND, "BED_NOT_FOUND", "Bed not found", "No bed exists with this id.");
    }

    public static ApiException admissionNotFound() {
        return new ApiException(HttpStatus.NOT_FOUND, "ADMISSION_NOT_FOUND", "Admission not found",
            "No admission exists with this id.");
    }

    /** HB010 (V19). */
    public static ApiException bedStatusConflict(String detail) {
        return new ApiException(HttpStatus.CONFLICT, "BED_STATUS_CONFLICT", "Bed status conflict", detail);
    }

    /** HB008 (V18/V19). */
    public static ApiException bedNotAvailable() {
        return new ApiException(HttpStatus.CONFLICT, "BED_NOT_AVAILABLE", "Bed not available",
            "The bed is not available or its ward is not in use.");
    }

    /** HB009 (V18). */
    public static ApiException admissionStateConflict(String detail) {
        return new ApiException(HttpStatus.CONFLICT, "ADMISSION_STATE_CONFLICT", "Admission state conflict", detail);
    }

    /** Geçmiş yatışlarda adı geçen yatak silinemez (admissions yabancı anahtarı). */
    public static ApiException bedHasHistory() {
        return new ApiException(HttpStatus.CONFLICT, "BED_HAS_HISTORY", "Bed has admission history",
            "A bed that appears in past admissions cannot be removed. Set it out of service instead.");
    }
}
