package org.hmscommunity.records.application;

import java.time.Instant;
import java.util.UUID;
import org.hmscommunity.outpatient.EncounterStatus;

/**
 * US-18 (#141): hastanın geçmiş muayenesi özeti (tarih, hekim, durum ve tanı).
 *
 * @param visitDate ziyaretin tarihi: randevunun başlangıç zamanı (#304), muayenenin sisteme girildiği an değil
 */
public record ExaminationSummary(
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
}
