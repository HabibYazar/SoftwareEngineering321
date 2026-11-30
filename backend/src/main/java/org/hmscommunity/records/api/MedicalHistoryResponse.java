package org.hmscommunity.records.api;

import com.fasterxml.jackson.annotation.JsonInclude;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.hmscommunity.records.domain.Allergy;
import org.hmscommunity.records.domain.AllergyType;
import org.hmscommunity.records.domain.HistoryCategory;
import org.hmscommunity.records.domain.MedicalHistory;

/**
 * OpenAPI {@code MedicalHistory}. Uyarı alanları: {@code hasAllergies}, {@code hasDrugAllergies} ve ilaç
 * alerjileri önce gelen {@code allergies}. {@code lastUpdatedAt} null ise kayıt hiç yapılmamıştır.
 */
public record MedicalHistoryResponse(UUID patientId, List<String> chronicConditions, List<String> previousIllnesses,
        List<String> surgeries, List<AllergyResponse> allergies, boolean hasAllergies, boolean hasDrugAllergies,
        long version, @JsonInclude(JsonInclude.Include.ALWAYS) Instant lastUpdatedAt) {

    @JsonInclude(JsonInclude.Include.NON_NULL)
    public record AllergyResponse(AllergyType type, String substance, String notes) {
    }

    static MedicalHistoryResponse from(MedicalHistory history) {
        List<Allergy> allergies = history.allergies();
        return new MedicalHistoryResponse(history.patientId(),
            history.entries(HistoryCategory.CHRONIC_CONDITION),
            history.entries(HistoryCategory.PAST_ILLNESS),
            history.entries(HistoryCategory.SURGERY),
            allergies.stream().map(a -> new AllergyResponse(a.type(), a.substance(), a.notes())).toList(),
            !allergies.isEmpty(),
            allergies.stream().anyMatch(a -> a.type() == AllergyType.DRUG),
            history.version(), history.lastUpdatedAt());
    }
}
