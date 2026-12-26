package org.hmscommunity.records.application;

import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Clock;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.List;
import java.util.UUID;
import org.hmscommunity.common.HospitalTime;
import org.hmscommunity.common.web.FieldViolation;
import org.hmscommunity.common.web.RequestValidationException;
import org.hmscommunity.patients.application.PatientNotFoundException;
import org.hmscommunity.patients.application.PatientRepository;
import org.hmscommunity.records.domain.MedicalReport;
import org.hmscommunity.records.domain.MedicalReport.Attachment;
import org.hmscommunity.security.AuthenticatedStaff;
import org.hmscommunity.security.audit.AuditService;
import org.hmscommunity.security.audit.AuditService.MedicalRecordSection;
import org.hmscommunity.staff.StaffIdentity;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * US-17.3 (#133): tıbbi raporlar ve PDF ekleri. Raporun yazarı oturum açan personeldir: hekim veya, Product Owner
 * kararıyla (#324, FR-17.3.11), yönetici. Yazar istekten alınmaz, bu yüzden başkası adına rapor yazılamaz; rapor
 * oluşturulduktan sonra değiştirilemez. Liste, rapor ve dosya görüntülemeleri ayrı ayrı denetlenir.
 */
@Service
@Transactional
public class MedicalReportService {

    private final MedicalReportRepository reports;
    private final PatientRepository patients;
    private final StaffIdentity staff;
    private final HospitalTime hospitalTime;
    private final AuditService audit;
    private final Clock clock;

    public MedicalReportService(MedicalReportRepository reports, PatientRepository patients, StaffIdentity staff,
            HospitalTime hospitalTime, AuditService audit, Clock clock) {
        this.reports = reports;
        this.patients = patients;
        this.staff = staff;
        this.hospitalTime = hospitalTime;
        this.audit = audit;
        this.clock = clock;
    }

    /** İndirilecek dosya ve gösterim adı. */
    public record Download(String fileName, byte[] content) {
    }

    public List<MedicalReport> list(UUID patientId, AuthenticatedStaff actor) {
        requirePatient(patientId);
        List<MedicalReport> result = reports.findByPatient(patientId);
        audit.medicalRecordViewed(actor, patientId, patientId, MedicalRecordSection.REPORTS);
        return result;
    }

    public MedicalReport get(UUID patientId, UUID reportId, AuthenticatedStaff actor) {
        MedicalReport report = requireReport(patientId, reportId);
        audit.medicalRecordViewed(actor, reportId, patientId, MedicalRecordSection.REPORT);
        return report;
    }

    public Download download(UUID patientId, UUID reportId, AuthenticatedStaff actor) {
        MedicalReport report = requireReport(patientId, reportId);
        if (report.attachment() == null) {
            throw new ReportNotFoundException();
        }
        byte[] content = reports.findFile(reportId).orElseThrow(ReportNotFoundException::new);
        audit.medicalRecordViewed(actor, reportId, patientId, MedicalRecordSection.REPORT_FILE);
        return new Download(report.attachment().fileName(), content);
    }

    /** @param file PDF eki; yoksa {@code null} (bu durumda rapor metni zorunludur) */
    public MedicalReport create(UUID patientId, MedicalReportInput input, UploadedFile file, AuthenticatedStaff actor) {
        UUID author = staff.staffMemberIdOf(actor.accountId())
            .orElseThrow(() -> new AccessDeniedException("Only active staff may write medical reports"));
        MedicalReport report = validated(patientId, input, file, author);
        requirePatient(patientId);
        return reports.insert(report, file == null ? null : file.content(), actor);
    }

    private MedicalReport validated(UUID patientId, MedicalReportInput input, UploadedFile file, UUID author) {
        List<FieldViolation> violations = new ArrayList<>();
        if (input.type() == null) {
            violations.add(new FieldViolation("type", "NotNull", "must not be null"));
        }
        String title = TextRules.required("title", input.title(), 200, violations);
        LocalDate date = input.reportDate();
        if (date == null) {
            violations.add(new FieldViolation("reportDate", "NotNull", "must not be null"));
        } else if (date.isBefore(MedicationService.EARLIEST)) {
            violations.add(new FieldViolation("reportDate", "Min", "must not be before " + MedicationService.EARLIEST));
        } else if (date.isAfter(clock.instant().atZone(hospitalTime.zone()).toLocalDate())) {
            violations.add(new FieldViolation("reportDate", "PastOrPresent", "must not be in the future"));
        }
        String content = TextRules.optional("content", input.content(), 10_000, violations);
        if (content == null && file == null) {
            violations.add(new FieldViolation("content", "NotBlank", "content or a PDF file is required"));
        }
        if (file != null) {
            violations.addAll(PdfPolicy.check(file));
        }
        if (!violations.isEmpty()) {
            throw new RequestValidationException(violations);
        }
        Attachment attachment = file == null ? null
            : new Attachment(PdfPolicy.safeName(file.fileName()), file.content().length, sha256(file.content()));
        return new MedicalReport(UUID.randomUUID(), patientId, input.type(), title, date, content, author, null, attachment, null);
    }

    private MedicalReport requireReport(UUID patientId, UUID reportId) {
        return reports.find(patientId, reportId).orElseThrow(ReportNotFoundException::new);
    }

    private void requirePatient(UUID patientId) {
        patients.findById(patientId).orElseThrow(PatientNotFoundException::new);
    }

    private static String sha256(byte[] content) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(content));
        } catch (NoSuchAlgorithmException impossible) {
            throw new IllegalStateException(impossible);
        }
    }
}
