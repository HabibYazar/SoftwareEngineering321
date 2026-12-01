package org.hmscommunity.records.application;

import java.util.ArrayList;
import java.util.EnumMap;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.hmscommunity.common.web.FieldViolation;
import org.hmscommunity.common.web.RequestValidationException;
import org.hmscommunity.patients.application.PatientNotFoundException;
import org.hmscommunity.patients.application.PatientRepository;
import org.hmscommunity.records.application.MedicalHistoryInput.AllergyInput;
import org.hmscommunity.records.domain.Allergy;
import org.hmscommunity.records.domain.HistoryCategory;
import org.hmscommunity.records.domain.MedicalHistory;
import org.hmscommunity.security.AuthenticatedStaff;
import org.hmscommunity.security.audit.AuditService;
import org.hmscommunity.security.audit.AuditService.MedicalRecordSection;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * US-17.2 (#126): tıbbi geçmiş ve alerjiler. Yetki güvenlik filtresinde ve veritabanında denetlenir;
 * görüntüleme burada, değişiklikler veritabanı tetikleyicilerinde denetim kaydına yazılır.
 */
@Service
@Transactional
public class MedicalHistoryService {

    static final int MAX_DESCRIPTION = 500;
    static final int MAX_SUBSTANCE = 200;
    static final int MAX_NOTES = 1000;
    /** Tek istekte liste başına üst sınır. */
    static final int MAX_ITEMS = 200;
    private static final Locale TURKISH = Locale.forLanguageTag("tr-TR");

    private final MedicalHistoryRepository histories;
    private final PatientRepository patients;
    private final AuditService audit;

    public MedicalHistoryService(MedicalHistoryRepository histories, PatientRepository patients, AuditService audit) {
        this.histories = histories;
        this.patients = patients;
        this.audit = audit;
    }

    public MedicalHistory get(UUID patientId, AuthenticatedStaff actor) {
        requirePatient(patientId);
        MedicalHistory history = histories.find(patientId).orElseGet(() -> MedicalHistory.neverRecorded(patientId));
        audit.medicalRecordViewed(actor, patientId, patientId, MedicalRecordSection.HISTORY);
        return history;
    }

    public MedicalHistory record(UUID patientId, MedicalHistoryInput input, AuthenticatedStaff actor) {
        MedicalHistory history = validated(patientId, input);
        requirePatient(patientId);
        return histories.replace(history, actor);
    }

    private void requirePatient(UUID patientId) {
        patients.findById(patientId).orElseThrow(PatientNotFoundException::new);
    }

    private static MedicalHistory validated(UUID patientId, MedicalHistoryInput input) {
        List<FieldViolation> violations = new ArrayList<>();
        Map<HistoryCategory, List<String>> entries = new EnumMap<>(HistoryCategory.class);
        entries.put(HistoryCategory.CHRONIC_CONDITION,
            descriptions(HistoryCategory.CHRONIC_CONDITION, input.chronicConditions(), violations));
        entries.put(HistoryCategory.PAST_ILLNESS,
            descriptions(HistoryCategory.PAST_ILLNESS, input.previousIllnesses(), violations));
        entries.put(HistoryCategory.SURGERY, descriptions(HistoryCategory.SURGERY, input.surgeries(), violations));
        List<Allergy> allergies = allergies(input.allergies(), violations);
        if (input.version() == null) {
            violations.add(new FieldViolation("version", "NotNull", "must not be null"));
        }
        if (!violations.isEmpty()) {
            throw new RequestValidationException(violations);
        }
        return new MedicalHistory(patientId, entries, allergies, input.version(), null);
    }

    private static List<String> descriptions(HistoryCategory category, List<String> values, List<FieldViolation> violations) {
        List<String> descriptions = new ArrayList<>();
        Set<String> seen = new HashSet<>();
        if (hasAcceptableSize(category.apiField(), values, violations)) {
            for (int i = 0; i < values.size(); i++) {
                String field = category.apiField() + "[" + i + "]";
                String description = TextRules.required(field, values.get(i), MAX_DESCRIPTION, violations);
                if (description != null && !seen.add(description.toLowerCase(TURKISH))) {
                    violations.add(new FieldViolation(field, "Duplicate", "must not repeat another entry"));
                }
                descriptions.add(description);
            }
        }
        return descriptions;
    }

    private static List<Allergy> allergies(List<AllergyInput> values, List<FieldViolation> violations) {
        List<Allergy> allergies = new ArrayList<>();
        Set<String> seen = new HashSet<>();
        if (hasAcceptableSize("allergies", values, violations)) {
            for (int i = 0; i < values.size(); i++) {
                String field = "allergies[" + i + "]";
                AllergyInput value = values.get(i);
                if (value == null || value.type() == null) {
                    violations.add(new FieldViolation(field + ".type", "NotNull", "must not be null"));
                }
                if (value == null) {
                    continue;
                }
                String substance = TextRules.required(field + ".substance", value.substance(), MAX_SUBSTANCE, violations);
                String notes = TextRules.optional(field + ".notes", value.notes(), MAX_NOTES, violations);
                if (substance != null && !seen.add(value.type() + "|" + substance.toLowerCase(TURKISH))) {
                    violations.add(new FieldViolation(field, "Duplicate", "must not repeat another allergy"));
                }
                allergies.add(new Allergy(value.type(), substance, notes));
            }
        }
        return allergies;
    }

    private static boolean hasAcceptableSize(String field, List<?> values, List<FieldViolation> violations) {
        if (values == null) {
            violations.add(new FieldViolation(field, "NotNull", "must not be null"));
            return false;
        }
        if (values.size() > MAX_ITEMS) {
            violations.add(new FieldViolation(field, "Size", "must contain at most " + MAX_ITEMS + " items"));
            return false;
        }
        return true;
    }
}
