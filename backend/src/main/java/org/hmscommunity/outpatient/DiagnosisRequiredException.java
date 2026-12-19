package org.hmscommunity.outpatient;

import org.hmscommunity.common.web.ApiException;
import org.springframework.http.HttpStatus;

/**
 * #302: muayene, tanısı (ICD-10 kodu veya tanı metni) olan bir not kaydedilmeden tamamlanamaz (HTTP 409).
 * Tamamlandıktan sonra ek not yazılamadığı için kural tamamlama anında uygulanır.
 */
public class DiagnosisRequiredException extends ApiException {

    public DiagnosisRequiredException() {
        super(HttpStatus.CONFLICT, "DIAGNOSIS_REQUIRED", "Diagnosis required",
            "Save a clinical note with a diagnosis before completing the examination.");
    }
}
