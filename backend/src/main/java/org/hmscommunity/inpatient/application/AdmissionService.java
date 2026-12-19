package org.hmscommunity.inpatient.application;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.regex.Pattern;
import org.hmscommunity.common.web.FieldViolation;
import org.hmscommunity.common.web.RequestValidationException;
import org.hmscommunity.inpatient.application.AdmissionRepository.Admission;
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

    public Admission admit(UUID patientId, UUID bedId, AuthenticatedStaff actor) {
        List<FieldViolation> violations = new ArrayList<>();
        if (patientId == null) {
            violations.add(new FieldViolation("patientId", "NotNull", "must not be null"));
        }
        if (bedId == null) {
            violations.add(new FieldViolation("bedId", "NotNull", "must not be null"));
        }
        if (!violations.isEmpty()) {
            throw new RequestValidationException(violations);
        }
        patients.findById(patientId).orElseThrow(PatientNotFoundException::new);
        if (!admissions.bedExists(bedId)) {
            throw InpatientProblems.bedNotFound();
        }
        UUID id = admissions.admit(patientId, bedId, actor);
        return admissions.find(id).orElseThrow(InpatientProblems::admissionNotFound);
    }

    public Admission discharge(UUID admissionId, AuthenticatedStaff actor) {
        Admission current = admissions.find(admissionId).orElseThrow(InpatientProblems::admissionNotFound);
        if (current.dischargedAt() != null) {
            throw InpatientProblems.admissionStateConflict("The patient has already been discharged.");
        }
        admissions.discharge(admissionId, actor);
        return admissions.find(admissionId).orElseThrow(InpatientProblems::admissionNotFound);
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
