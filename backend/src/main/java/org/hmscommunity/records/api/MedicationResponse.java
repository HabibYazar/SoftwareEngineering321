package org.hmscommunity.records.api;

import com.fasterxml.jackson.annotation.JsonInclude;
import java.time.LocalDate;
import java.util.UUID;
import org.hmscommunity.records.domain.Medication;
import org.hmscommunity.records.domain.MedicationStatus;

/** OpenAPI {@code Medication}. */
@JsonInclude(JsonInclude.Include.NON_NULL)
public record MedicationResponse(UUID id, String name, String dosage, LocalDate startDate, LocalDate endDate, String notes,
        MedicationStatus status, long version) {

    static MedicationResponse from(Medication medication, LocalDate today) {
        return new MedicationResponse(medication.id(), medication.name(), medication.dosage(), medication.startDate(),
            medication.endDate(), medication.notes(),
            medication.isCurrent(today) ? MedicationStatus.CURRENT : MedicationStatus.PAST, medication.version());
    }
}
