package org.hmscommunity.records.application;

import java.util.List;
import java.util.UUID;
import org.hmscommunity.patients.application.PatientNotFoundException;
import org.hmscommunity.patients.application.PatientRepository;
import org.hmscommunity.security.AuthenticatedStaff;
import org.hmscommunity.security.audit.AuditService;
import org.hmscommunity.security.audit.AuditService.MedicalRecordSection;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * US-18 (#141): hastanın geçmiş muayenelerini listeler.
 *
 * <p>Yalnızca {@code CLINICAL_RECORD_VIEW} yetkisine sahip roller (Physician ve Administrator) erişebilir;
 * her görüntüleme {@link AuditService#medicalRecordViewed} ile denetlenir.
 */
@Service
@Transactional
public class ExaminationHistoryService {

    private final ExaminationHistoryRepository examinations;
    private final PatientRepository patients;
    private final AuditService audit;

    public ExaminationHistoryService(ExaminationHistoryRepository examinations, PatientRepository patients,
            AuditService audit) {
        this.examinations = examinations;
        this.patients = patients;
        this.audit = audit;
    }

    public List<ExaminationSummary> list(UUID patientId, AuthenticatedStaff actor) {
        patients.findById(patientId).orElseThrow(PatientNotFoundException::new);
        List<ExaminationSummary> result = examinations.findByPatient(patientId);
        audit.medicalRecordViewed(actor, patientId, patientId, MedicalRecordSection.EXAMINATIONS);
        return result;
    }
}
