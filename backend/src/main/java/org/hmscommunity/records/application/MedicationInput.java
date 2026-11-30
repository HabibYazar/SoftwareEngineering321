package org.hmscommunity.records.application;

import java.time.LocalDate;

/** @param version yalnızca güncellemede zorunludur: istemcinin okuduğu sürüm */
public record MedicationInput(String name, String dosage, LocalDate startDate, LocalDate endDate, String notes, Long version) {
}
