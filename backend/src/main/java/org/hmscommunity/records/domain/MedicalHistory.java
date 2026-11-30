package org.hmscommunity.records.domain;

import java.time.Instant;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * Bir hastanın tıbbi geçmişi ve alerjileri (US-17.2).
 *
 * @param version iyimser kilit sürümü; hiç kaydedilmemişse 0
 * @param lastUpdatedAt son kayıt anı; {@code null} ise geçmiş hiç kaydedilmemiştir. Bu durum "alerjisi yok"
 *     anlamına gelmez ve kullanıcıya öyle gösterilmemelidir
 */
public record MedicalHistory(UUID patientId, Map<HistoryCategory, List<String>> entries, List<Allergy> allergies,
        long version, Instant lastUpdatedAt) {

    public MedicalHistory {
        entries = Map.copyOf(entries);
        // İlaç alerjileri uyarıda her zaman önce gelir; tür içindeki sıra korunur.
        allergies = allergies.stream().sorted(Comparator.comparing(Allergy::type)).toList();
    }

    public static MedicalHistory neverRecorded(UUID patientId) {
        return new MedicalHistory(patientId, Map.of(), List.of(), 0, null);
    }

    public List<String> entries(HistoryCategory category) {
        return entries.getOrDefault(category, List.of());
    }
}
