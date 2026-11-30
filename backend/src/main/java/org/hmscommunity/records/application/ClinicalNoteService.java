package org.hmscommunity.records.application;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.UUID;
import org.hmscommunity.common.web.FieldViolation;
import org.hmscommunity.common.web.RequestValidationException;
import org.hmscommunity.outpatient.EncounterDirectory;
import org.hmscommunity.outpatient.EncounterReference;
import org.hmscommunity.records.domain.ClinicalNote;
import org.hmscommunity.records.domain.Icd10Code;
import org.hmscommunity.security.AuthenticatedStaff;
import org.hmscommunity.security.audit.AuditService;
import org.hmscommunity.security.audit.AuditService.MedicalRecordSection;
import org.hmscommunity.staff.PhysicianIdentity;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * US-17.1 (#119): muayene notu ve tanı.
 *
 * <p>Not yalnızca muayenenin kendi doktoru tarafından ve yalnızca muayene sürerken yazılabilir; tamamlandıktan
 * sonra salt okunurdur. Aynı kurallar eşzamanlı istekler için veritabanında da uygulanır (V8).
 */
@Service
@Transactional
public class ClinicalNoteService {

    static final int MAX_COMPLAINT = 2000;
    static final int MAX_FINDINGS = 4000;
    static final int MAX_DIAGNOSIS = 1000;

    private final ClinicalNoteRepository notes;
    private final EncounterDirectory encounters;
    private final Icd10Catalog icd10;
    private final PhysicianIdentity physicians;
    private final AuditService audit;

    public ClinicalNoteService(ClinicalNoteRepository notes, EncounterDirectory encounters, Icd10Catalog icd10,
            PhysicianIdentity physicians, AuditService audit) {
        this.notes = notes;
        this.encounters = encounters;
        this.icd10 = icd10;
        this.physicians = physicians;
        this.audit = audit;
    }

    public ClinicalNoteView get(UUID encounterId, AuthenticatedStaff actor) {
        EncounterReference encounter = requireEncounter(encounterId);
        ClinicalNote note = notes.find(encounterId).orElseThrow(ClinicalNoteNotFoundException::new);
        audit.medicalRecordViewed(actor, encounterId, note.patientId(), MedicalRecordSection.CLINICAL_NOTE);
        return new ClinicalNoteView(note, encounter.active());
    }

    public ClinicalNoteView save(UUID encounterId, ClinicalNoteInput input, AuthenticatedStaff actor) {
        EncounterReference encounter = requireEncounter(encounterId);
        if (physicians.physicianIdOf(actor.accountId()).filter(encounter.physicianId()::equals).isEmpty()) {
            throw new AccessDeniedException("Only the assigned physician may write the examination note");
        }
        if (!encounter.active()) {
            throw new RecordLockedException();
        }
        // Hasta istekten değil muayeneden alınır; not yanlış hastaya bağlanamaz.
        return new ClinicalNoteView(notes.save(validated(encounter, input), actor), true);
    }

    private EncounterReference requireEncounter(UUID encounterId) {
        return encounters.find(encounterId).orElseThrow(EncounterNotFoundException::new);
    }

    private ClinicalNote validated(EncounterReference encounter, ClinicalNoteInput input) {
        List<FieldViolation> violations = new ArrayList<>();
        String complaint = TextRules.required("complaint", input.complaint(), MAX_COMPLAINT, violations);
        String findings = TextRules.required("findings", input.findings(), MAX_FINDINGS, violations);
        String diagnosis = TextRules.optional("diagnosis", input.diagnosis(), MAX_DIAGNOSIS, violations);
        String code = null;
        if (input.icd10Code() != null && !input.icd10Code().isBlank()) {
            Icd10Code selected = icd10.findActive(input.icd10Code().strip().toUpperCase(Locale.ROOT)).orElse(null);
            if (selected == null) {
                violations.add(new FieldViolation("icd10Code", "NotAllowed", "must be one of the predefined ICD-10 codes"));
            } else {
                code = selected.code();
                diagnosis = diagnosis == null ? selected.title() : diagnosis;
            }
        } else if (diagnosis == null) {
            violations.add(new FieldViolation("diagnosis", "NotBlank", "diagnosis or icd10Code is required"));
        }
        if (!violations.isEmpty()) {
            throw new RequestValidationException(violations);
        }
        return new ClinicalNote(encounter.id(), encounter.patientId(), complaint, findings, diagnosis, code, null);
    }
}
