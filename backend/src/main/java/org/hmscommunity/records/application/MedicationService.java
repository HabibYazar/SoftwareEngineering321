package org.hmscommunity.records.application;

import java.time.Clock;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.UUID;
import org.hmscommunity.common.HospitalTime;
import org.hmscommunity.common.web.ConcurrentUpdateException;
import org.hmscommunity.common.web.FieldViolation;
import org.hmscommunity.common.web.RequestValidationException;
import org.hmscommunity.patients.application.PatientNotFoundException;
import org.hmscommunity.patients.application.PatientRepository;
import org.hmscommunity.records.domain.Medication;
import org.hmscommunity.security.AuthenticatedStaff;
import org.hmscommunity.security.audit.AuditService;
import org.hmscommunity.security.audit.AuditService.MedicalRecordSection;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** US-17.3 (#133): güncel ve geçmiş ilaçlar. */
@Service
@Transactional
public class MedicationService {

    static final LocalDate EARLIEST = LocalDate.of(1900, 1, 1);
    /** Planlanan bitiş için üst sınır; bunun ötesi yazım hatasıdır. */
    static final int MAX_YEARS_AHEAD = 10;

    private final MedicationRepository medications;
    private final PatientRepository patients;
    private final HospitalTime hospitalTime;
    private final AuditService audit;
    private final Clock clock;

    public MedicationService(MedicationRepository medications, PatientRepository patients, HospitalTime hospitalTime,
            AuditService audit, Clock clock) {
        this.medications = medications;
        this.patients = patients;
        this.hospitalTime = hospitalTime;
        this.audit = audit;
        this.clock = clock;
    }

    /** Hastane saat dilimindeki gün; bir ilacın güncel olup olmadığı buna göre belirlenir. */
    public LocalDate today() {
        return clock.instant().atZone(hospitalTime.zone()).toLocalDate();
    }

    /** Önce güncel ilaçlar, sonra geçmiş ilaçlar; her grupta en son başlanan önce gelir. */
    public List<Medication> list(UUID patientId, AuthenticatedStaff actor) {
        requirePatient(patientId);
        LocalDate today = today();
        List<Medication> result = medications.findByPatient(patientId).stream()
            .sorted(Comparator.comparing((Medication medication) -> !medication.isCurrent(today))
                .thenComparing(Medication::startDate, Comparator.reverseOrder()))
            .toList();
        audit.medicalRecordViewed(actor, patientId, patientId, MedicalRecordSection.MEDICATIONS);
        return result;
    }

    public Medication add(UUID patientId, MedicationInput input, AuthenticatedStaff actor) {
        Medication medication = validated(UUID.randomUUID(), patientId, input, 0);
        requirePatient(patientId);
        return medications.insert(medication, actor);
    }

    /** Örneğin bitiş tarihi girmek veya bir yazım hatasını düzeltmek için; tüm alanlar değiştirilir. */
    public Medication update(UUID patientId, UUID medicationId, MedicationInput input, AuthenticatedStaff actor) {
        if (input.version() == null) {
            throw new RequestValidationException(List.of(new FieldViolation("version", "NotNull", "must not be null")));
        }
        Medication medication = validated(medicationId, patientId, input, input.version());
        medications.find(patientId, medicationId).orElseThrow(MedicationNotFoundException::new);
        return medications.update(medication, actor).orElseThrow(ConcurrentUpdateException::new);
    }

    private void requirePatient(UUID patientId) {
        patients.findById(patientId).orElseThrow(PatientNotFoundException::new);
    }

    private Medication validated(UUID id, UUID patientId, MedicationInput input, long version) {
        List<FieldViolation> violations = new ArrayList<>();
        String name = TextRules.required("name", input.name(), 200, violations);
        String dosage = TextRules.optional("dosage", input.dosage(), 200, violations);
        String notes = TextRules.optional("notes", input.notes(), 1000, violations);
        LocalDate today = today();
        if (input.startDate() == null) {
            violations.add(new FieldViolation("startDate", "NotNull", "must not be null"));
        } else if (input.startDate().isBefore(EARLIEST)) {
            violations.add(new FieldViolation("startDate", "Min", "must not be before " + EARLIEST));
        } else if (input.startDate().isAfter(today)) {
            violations.add(new FieldViolation("startDate", "PastOrPresent", "must not be in the future"));
        }
        if (input.endDate() != null) {
            if (input.startDate() != null && input.endDate().isBefore(input.startDate())) {
                violations.add(new FieldViolation("endDate", "BeforeStart", "must not be before startDate"));
            } else if (input.endDate().isAfter(today.plusYears(MAX_YEARS_AHEAD))) {
                violations.add(new FieldViolation("endDate", "Max", "must be within " + MAX_YEARS_AHEAD + " years"));
            }
        }
        if (!violations.isEmpty()) {
            throw new RequestValidationException(violations);
        }
        return new Medication(id, patientId, name, dosage, input.startDate(), input.endDate(), notes, version);
    }
}
