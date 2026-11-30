package org.hmscommunity.records.domain;

import java.time.Instant;
import java.util.UUID;

/**
 * Bir muayenenin notu ve tanısı (US-17.1).
 *
 * @param icd10Code ICD-10 alt kümesinden seçilen kod; serbest metin tanıda {@code null}
 * @param updatedAt son kayıt anı; henüz kaydedilmemişse {@code null}
 */
public record ClinicalNote(UUID encounterId, UUID patientId, String complaint, String findings, String diagnosis,
        String icd10Code, Instant updatedAt) {
}
