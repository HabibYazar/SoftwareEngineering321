package org.hmscommunity.records.application;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import org.hmscommunity.common.web.RequestValidationException;
import org.hmscommunity.patients.application.PatientNotFoundException;
import org.hmscommunity.patients.domain.Patient;
import org.hmscommunity.records.domain.MedicalReport;
import org.hmscommunity.records.domain.ReportType;
import org.hmscommunity.security.AuthenticatedStaff;
import org.hmscommunity.security.StaffRole;
import org.hmscommunity.security.audit.AuditService;
import org.hmscommunity.testsupport.InMemoryAppointmentRepository;
import org.hmscommunity.testsupport.InMemoryMedicalReports;
import org.hmscommunity.testsupport.InMemoryPatientRepository;
import org.hmscommunity.testsupport.MutableClock;
import org.hmscommunity.testsupport.RecordingAuditEventStore;
import org.hmscommunity.testsupport.SyntheticPatients;
import org.hmscommunity.testsupport.SyntheticPdf;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.security.access.AccessDeniedException;

/** US-17.3 (#133): tıbbi rapor kuralları. */
class MedicalReportServiceTest {

    private static final UUID PHYSICIAN_ID = UUID.randomUUID();
    private static final UUID ADMINISTRATOR_ID = UUID.randomUUID();
    private static final AuthenticatedStaff PHYSICIAN =
        new AuthenticatedStaff(UUID.randomUUID(), "test.physician", StaffRole.PHYSICIAN, UUID.randomUUID());
    private static final AuthenticatedStaff ADMINISTRATOR =
        new AuthenticatedStaff(UUID.randomUUID(), "test.administrator", StaffRole.ADMINISTRATOR, UUID.randomUUID());
    private static final AuthenticatedStaff WITHOUT_STAFF_RECORD =
        new AuthenticatedStaff(UUID.randomUUID(), "test.unlinked", StaffRole.PHYSICIAN, UUID.randomUUID());
    private static final Map<UUID, UUID> STAFF =
        Map.of(PHYSICIAN.accountId(), PHYSICIAN_ID, ADMINISTRATOR.accountId(), ADMINISTRATOR_ID);
    private static final LocalDate TODAY = LocalDate.of(2026, 12, 1);
    private static final UploadedFile PDF = new UploadedFile("../rapor.pdf", "application/pdf", SyntheticPdf.minimal());

    private final MutableClock clock = new MutableClock(Instant.parse("2026-11-30T21:30:00Z"));
    private final InMemoryPatientRepository patients = new InMemoryPatientRepository();
    private final InMemoryMedicalReports repository = new InMemoryMedicalReports();
    private final RecordingAuditEventStore auditStore = new RecordingAuditEventStore();
    private final MedicalReportService service = new MedicalReportService(repository, patients,
        account -> Optional.ofNullable(STAFF.get(account)),
        () -> InMemoryAppointmentRepository.ZONE, new AuditService(auditStore, clock), clock);
    private UUID patientId;

    @BeforeEach
    void registerPatient() {
        patientId = patients.insert(Patient.create(UUID.randomUUID(), SyntheticPatients.NATIONAL_ID,
            SyntheticPatients.mildDetails()), PHYSICIAN).id();
    }

    private static MedicalReportInput text(LocalDate date) {
        return new MedicalReportInput(ReportType.SICK_LEAVE, " Sentetik istirahat ", date, "Sentetik metin");
    }

    private List<String> violations(MedicalReportInput input, UploadedFile file) {
        RequestValidationException[] captured = new RequestValidationException[1];
        assertThatThrownBy(() -> service.create(patientId, input, file, PHYSICIAN))
            .isInstanceOfSatisfying(RequestValidationException.class, ex -> captured[0] = ex);
        assertThat(repository.count()).isZero();
        return captured[0].violations().stream().map(v -> v.field() + " " + v.code()).toList();
    }

    @Test
    void textReportIsCreatedByTheSignedInPhysician() {
        MedicalReport report = service.create(patientId, text(TODAY), null, PHYSICIAN);

        assertThat(report.authorId()).isEqualTo(PHYSICIAN_ID);
        assertThat(report.title()).isEqualTo("Sentetik istirahat");
        assertThat(report.attachment()).isNull();
        assertThat(service.get(patientId, report.id(), PHYSICIAN)).isEqualTo(report);
    }

    @Test
    void pdfIsStoredUnchangedWithASafeNameAndDigest() {
        MedicalReport report = service.create(patientId, new MedicalReportInput(ReportType.HEALTH, "Sentetik", TODAY, null),
            PDF, PHYSICIAN);

        assertThat(report.attachment().fileName()).isEqualTo("rapor.pdf");
        assertThat(report.attachment().size()).isEqualTo(PDF.content().length);
        assertThat(report.attachment().sha256()).matches("[0-9a-f]{64}");
        MedicalReportService.Download download = service.download(patientId, report.id(), PHYSICIAN);
        assertThat(download.fileName()).isEqualTo("rapor.pdf");
        assertThat(download.content()).isEqualTo(PDF.content());
    }

    @Test
    void reportsAreListedChronologically() {
        service.create(patientId, text(TODAY), null, PHYSICIAN);
        service.create(patientId, text(TODAY.minusYears(1)), null, PHYSICIAN);
        service.create(patientId, text(TODAY.minusMonths(1)), null, PHYSICIAN);

        assertThat(service.list(patientId, PHYSICIAN)).extracting(MedicalReport::reportDate)
            .containsExactly(TODAY.minusYears(1), TODAY.minusMonths(1), TODAY);
    }

    /** Product Owner kararı, 22 Aralık 2026 (#324, FR-17.3.11): yönetici de yazar, rapor kendi adına kaydedilir. */
    @Test
    void theAdministratorWritesReportsInTheirOwnName() {
        MedicalReport text = service.create(patientId, text(TODAY), null, ADMINISTRATOR);
        MedicalReport pdf = service.create(patientId, new MedicalReportInput(ReportType.HEALTH, "Sentetik", TODAY, null),
            PDF, ADMINISTRATOR);

        assertThat(List.of(text, pdf)).extracting(MedicalReport::authorId).containsOnly(ADMINISTRATOR_ID);
        assertThat(service.download(patientId, pdf.id(), ADMINISTRATOR).content()).isEqualTo(PDF.content());
    }

    @Test
    void accountsWithoutAnActiveStaffRecordMayNotWriteReports() {
        assertThatThrownBy(() -> service.create(patientId, text(TODAY), null, WITHOUT_STAFF_RECORD))
            .isInstanceOf(AccessDeniedException.class);
        assertThat(repository.count()).isZero();
    }

    @Test
    void invalidReportsAreRejected() {
        assertThat(violations(new MedicalReportInput(null, " ", null, " "), null))
            .containsExactly("type NotNull", "title NotBlank", "reportDate NotNull", "content NotBlank");
        assertThat(violations(text(TODAY.plusDays(1)), null)).containsExactly("reportDate PastOrPresent");
        assertThat(violations(text(LocalDate.of(1899, 12, 31)), null)).containsExactly("reportDate Min");
        assertThat(violations(new MedicalReportInput(ReportType.OTHER, "x".repeat(201), TODAY, "x".repeat(10_001)), null))
            .containsExactly("title Size", "content Size");
        assertThat(violations(text(TODAY), new UploadedFile("rapor.pdf", "application/pdf", "<html>".getBytes())))
            .containsExactly("file InvalidPdf");
    }

    @Test
    void reportsBelongToTheirPatient() {
        MedicalReport report = service.create(patientId, text(TODAY), PDF, PHYSICIAN);
        UUID otherPatient = patients.insert(Patient.create(UUID.randomUUID(), SyntheticPatients.OTHER_NATIONAL_ID,
            SyntheticPatients.mildDetails()), PHYSICIAN).id();

        assertThatThrownBy(() -> service.get(otherPatient, report.id(), PHYSICIAN)).isInstanceOf(ReportNotFoundException.class);
        assertThatThrownBy(() -> service.download(otherPatient, report.id(), PHYSICIAN)).isInstanceOf(ReportNotFoundException.class);
        assertThat(auditStore.events()).isEmpty();
    }

    @Test
    void missingPatientsReportsAndAttachmentsAreNotFound() {
        MedicalReport textOnly = service.create(patientId, text(TODAY), null, PHYSICIAN);

        assertThatThrownBy(() -> service.list(UUID.randomUUID(), PHYSICIAN)).isInstanceOf(PatientNotFoundException.class);
        assertThatThrownBy(() -> service.create(UUID.randomUUID(), text(TODAY), null, PHYSICIAN))
            .isInstanceOf(PatientNotFoundException.class);
        assertThatThrownBy(() -> service.get(patientId, UUID.randomUUID(), PHYSICIAN)).isInstanceOf(ReportNotFoundException.class);
        assertThatThrownBy(() -> service.download(patientId, textOnly.id(), PHYSICIAN)).isInstanceOf(ReportNotFoundException.class);
    }

    @Test
    void everyKindOfAccessIsAuditedWithoutContent() {
        MedicalReport report = service.create(patientId, text(TODAY), PDF, PHYSICIAN);

        service.list(patientId, PHYSICIAN);
        service.get(patientId, report.id(), PHYSICIAN);
        service.download(patientId, report.id(), PHYSICIAN);

        assertThat(auditStore.events()).extracting(event -> event.details().get("section"))
            .containsExactly("REPORTS", "REPORT", "REPORT_FILE");
        assertThat(auditStore.events()).allSatisfy(event -> assertThat(event.details().toString()).doesNotContain("Sentetik"));
    }
}
