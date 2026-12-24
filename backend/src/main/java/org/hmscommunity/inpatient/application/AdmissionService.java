package org.hmscommunity.inpatient.application;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.regex.Pattern;
import org.hmscommunity.common.web.FieldViolation;
import org.hmscommunity.common.web.RequestValidationException;
import org.hmscommunity.inpatient.application.AdmissionRepository.Admission;
import org.hmscommunity.inpatient.application.AdmissionRepository.PhysicianChoice;
import org.hmscommunity.patients.application.PatientNotFoundException;
import org.hmscommunity.patients.application.PatientRepository;
import org.hmscommunity.patients.domain.Patient;
import org.hmscommunity.security.AuthenticatedStaff;
import org.hmscommunity.security.audit.AuditService;
import org.hmscommunity.security.audit.AuditService.AccessChannel;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * US-23 (#299): hastayı müsait bir yatağa yatırma, taburcu etme ve açık yatışları listeleme.
 *
 * <p>Yetki (PO, 15 ve 18 Aralık 2026): Hekim, Doktor, Hemşire ve Yönetici yatırır/taburcu eder; Resepsiyonist yalnızca
 * görür. Listede ve hasta aramasında görünen her hasta, görüntüleme olarak denetlenir (US-03); yatış ve taburcunun
 * kendisi veritabanı tetikleyicisiyle loglanır.
 */
@Service
@Transactional
public class AdmissionService {

    static final int MAX_LOOKUP_RESULTS = 20;
    static final int MIN_NAME_QUERY = 2;
    static final int MAX_NAME_QUERY = 150;
    /** V31: ck_admissions_reason ve ck_admissions_summary. */
    static final int MAX_REASON = 1000;
    static final int MAX_SUMMARY = 4000;
    private static final Pattern NATIONAL_ID = Pattern.compile("^[0-9]{11}$");

    private final AdmissionRepository admissions;
    private final PatientRepository patients;
    private final AuditService audit;

    public AdmissionService(AdmissionRepository admissions, PatientRepository patients, AuditService audit) {
        this.admissions = admissions;
        this.patients = patients;
        this.audit = audit;
    }

    /** Yatış formu için küçük hasta araması: hemşirelerin hasta görüntüleme izni yoktur (#315). */
    public record PatientMatch(UUID id, String fullName, LocalDate dateOfBirth) {
    }

    public List<Admission> openAdmissions(AuthenticatedStaff actor) {
        List<Admission> open = admissions.openAdmissions();
        open.stream().map(Admission::patientId).distinct()
            .forEach(patientId -> audit.patientRecordViewed(actor, patientId, AccessChannel.ADMISSIONS));
        return open;
    }

    /**
     * #361 (US-23, FR-23.10): yeni yatışta neden ve sorumlu hekim zorunludur. V31 öncesi yatışlarda bu alanlar boş
     * kalabilir; veritabanı yalnızca biçimi ve hekim kuralını denetler.
     */
    public Admission admit(UUID patientId, UUID bedId, String reason, UUID responsiblePhysicianId, AuthenticatedStaff actor) {
        List<FieldViolation> violations = new ArrayList<>();
        if (patientId == null) {
            violations.add(new FieldViolation("patientId", "NotNull", "must not be null"));
        }
        if (bedId == null) {
            violations.add(new FieldViolation("bedId", "NotNull", "must not be null"));
        }
        String text = clinicalText(reason, "reason", MAX_REASON, violations);
        physician(responsiblePhysicianId, null, violations);
        if (!violations.isEmpty()) {
            throw new RequestValidationException(violations);
        }
        patients.findById(patientId).orElseThrow(PatientNotFoundException::new);
        if (!admissions.bedExists(bedId)) {
            throw InpatientProblems.bedNotFound();
        }
        UUID id = admissions.admit(patientId, bedId, text, responsiblePhysicianId, actor);
        return admissions.find(id).orElseThrow(InpatientProblems::admissionNotFound);
    }

    /** #361 (FR-23.10): taburcu özeti zorunludur ve taburcuyla birlikte yazılır. */
    public Admission discharge(UUID admissionId, String dischargeSummary, AuthenticatedStaff actor) {
        Admission current = admissions.find(admissionId).orElseThrow(InpatientProblems::admissionNotFound);
        if (current.dischargedAt() != null) {
            throw InpatientProblems.admissionStateConflict("The patient has already been discharged.");
        }
        List<FieldViolation> violations = new ArrayList<>();
        String summary = clinicalText(dischargeSummary, "dischargeSummary", MAX_SUMMARY, violations);
        if (!violations.isEmpty()) {
            throw new RequestValidationException(violations);
        }
        admissions.discharge(admissionId, summary, actor);
        return admissions.find(admissionId).orElseThrow(InpatientProblems::admissionNotFound);
    }

    /**
     * #361 (FR-23.8): yatış sürerken neden düzeltilir veya hasta başka hekime devredilir. Kayıttaki hekimin hesabı
     * sonradan kapatılmışsa değiştirilmeden bırakılabilir (V31).
     */
    public Admission updateDetails(UUID admissionId, String reason, UUID responsiblePhysicianId, AuthenticatedStaff actor) {
        Admission current = admissions.find(admissionId).orElseThrow(InpatientProblems::admissionNotFound);
        if (current.dischargedAt() != null) {
            throw InpatientProblems.admissionStateConflict("The patient has already been discharged.");
        }
        List<FieldViolation> violations = new ArrayList<>();
        String text = clinicalText(reason, "reason", MAX_REASON, violations);
        physician(responsiblePhysicianId, current.responsiblePhysicianId(), violations);
        if (!violations.isEmpty()) {
            throw new RequestValidationException(violations);
        }
        admissions.updateDetails(admissionId, text, responsiblePhysicianId, actor);
        return admissions.find(admissionId).orElseThrow(InpatientProblems::admissionNotFound);
    }

    public List<PhysicianChoice> physicians() {
        return admissions.physicians();
    }

    private static String clinicalText(String value, String field, int max, List<FieldViolation> violations) {
        String text = value == null ? "" : value.strip();
        if (text.isEmpty()) {
            violations.add(new FieldViolation(field, "NotBlank", "must not be blank"));
        } else if (text.length() > max) {
            violations.add(new FieldViolation(field, "Size", "size must be between 1 and " + max));
        }
        return text;
    }

    private void physician(UUID id, UUID unchanged, List<FieldViolation> violations) {
        if (id == null) {
            violations.add(new FieldViolation("responsiblePhysicianId", "NotNull", "must not be null"));
        } else if (!id.equals(unchanged) && !admissions.isSelectablePhysician(id)) {
            violations.add(new FieldViolation("responsiblePhysicianId", "NotAllowed", "must be a physician with an active account"));
        }
    }

    /** 11 haneli değer ulusal kimlik numarasıyla birebir, diğerleri adla kısmi (Türkçe, harf duyarsız) aranır. */
    @Transactional
    public List<PatientMatch> lookup(String query, AuthenticatedStaff actor) {
        String text = query == null ? "" : query.strip().replaceAll("\\s+", " ");
        List<Patient> found;
        if (NATIONAL_ID.matcher(text).matches()) {
            found = patients.findByNationalId(text).map(List::of).orElse(List.of());
        } else if (text.length() < MIN_NAME_QUERY || text.length() > MAX_NAME_QUERY) {
            throw new RequestValidationException(List.of(new FieldViolation("query", "Size",
                "must be an 11-digit national ID or a name of " + MIN_NAME_QUERY + "-" + MAX_NAME_QUERY + " characters")));
        } else {
            found = patients.searchByName(text);
        }
        List<Patient> shown = found.stream().limit(MAX_LOOKUP_RESULTS).toList();
        shown.forEach(patient -> audit.patientRecordViewed(actor, patient.id(), AccessChannel.SEARCH_RESULT));
        return shown.stream()
            .map(patient -> new PatientMatch(patient.id(), patient.firstName() + " " + patient.lastName(), patient.dateOfBirth()))
            .toList();
    }
}
