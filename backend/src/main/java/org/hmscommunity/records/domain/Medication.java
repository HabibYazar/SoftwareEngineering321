package org.hmscommunity.records.domain;

import java.time.LocalDate;
import java.util.UUID;

/**
 * Hastanın kullandığı veya kullanmış olduğu ilaç (US-17.3).
 *
 * @param endDate son kullanım günü; {@code null} ise ilaç sürüyor
 */
public record Medication(UUID id, UUID patientId, String name, String dosage, LocalDate startDate, LocalDate endDate,
        String notes, long version) {

    public boolean isCurrent(LocalDate today) {
        return endDate == null || !endDate.isBefore(today);
    }
}
