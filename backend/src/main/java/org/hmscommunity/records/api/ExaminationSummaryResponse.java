package org.hmscommunity.records.api;

import com.fasterxml.jackson.annotation.JsonInclude;
import java.time.Instant;
import java.util.UUID;
import org.hmscommunity.outpatient.EncounterStatus;
import org.hmscommunity.records.application.ExaminationSummary;

/** OpenAPI {@code ExaminationSummary}. */
@JsonInclude(JsonInclude.Include.NON_NULL)
public record ExaminationSummaryResponse(
        UUID encounterId,
        UUID appointmentId,
        UUID patientId,
        UUID physicianId,
        String physicianName,
        EncounterStatus status,
        Instant visitDate,
        Instant startedAt,
        Instant completedAt,
        String diagnosis,
        String icd10Code,
        boolean hasClinicalNote) {

    static ExaminationSummaryResponse from(ExaminationSummary summary) {
        return new ExaminationSummaryResponse(summary.encounterId(), summary.appointmentId(), summary.patientId(),
            summary.physicianId(), summary.physicianName(), summary.status(), summary.visitDate(), summary.startedAt(),
            summary.completedAt(), summary.diagnosis(), summary.icd10Code(), summary.hasClinicalNote());
    }
}
