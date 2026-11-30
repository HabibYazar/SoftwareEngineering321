package org.hmscommunity.records.application;

import java.util.List;
import org.hmscommunity.records.domain.AllergyType;

/**
 * Kaydın tamamını değiştiren istek. Dört liste de zorunludur: gönderilmeyen bir liste "boş" sayılsaydı eksik
 * bir istek alerjileri sessizce silebilirdi.
 *
 * @param version istemcinin okuduğu sürüm; hiç kaydedilmemişse 0
 */
public record MedicalHistoryInput(List<String> chronicConditions, List<String> previousIllnesses,
        List<String> surgeries, List<AllergyInput> allergies, Long version) {

    public record AllergyInput(AllergyType type, String substance, String notes) {
    }
}
