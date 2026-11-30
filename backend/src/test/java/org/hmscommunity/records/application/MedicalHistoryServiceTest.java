package org.hmscommunity.records.application;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.Instant;
import java.util.Collections;
import java.util.List;
import java.util.UUID;
import org.hmscommunity.common.web.ConcurrentUpdateException;
import org.hmscommunity.common.web.FieldViolation;
import org.hmscommunity.common.web.RequestValidationException;
import org.hmscommunity.patients.application.PatientNotFoundException;
import org.hmscommunity.patients.domain.Patient;
import org.hmscommunity.records.application.MedicalHistoryInput.AllergyInput;
import org.hmscommunity.records.domain.Allergy;
import org.hmscommunity.records.domain.AllergyType;
import org.hmscommunity.records.domain.HistoryCategory;
import org.hmscommunity.records.domain.MedicalHistory;
import org.hmscommunity.security.AuthenticatedStaff;
import org.hmscommunity.security.StaffRole;
import org.hmscommunity.security.audit.AuditResourceType;
import org.hmscommunity.security.audit.AuditService;
import org.hmscommunity.testsupport.InMemoryMedicalHistoryRepository;
import org.hmscommunity.testsupport.InMemoryPatientRepository;
import org.hmscommunity.testsupport.MutableClock;
import org.hmscommunity.testsupport.RecordingAuditEventStore;
import org.hmscommunity.testsupport.SyntheticPatients;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

/** US-17.2 (#126): tıbbi geçmiş ve alerji kuralları. */
class MedicalHistoryServiceTest {

    private static final AuthenticatedStaff PHYSICIAN =
        new AuthenticatedStaff(UUID.randomUUID(), "test.physician", StaffRole.PHYSICIAN, UUID.randomUUID());

    private final InMemoryPatientRepository patients = new InMemoryPatientRepository();
    private final RecordingAuditEventStore auditStore = new RecordingAuditEventStore();
    private final MedicalHistoryService service = new MedicalHistoryService(new InMemoryMedicalHistoryRepository(), patients,
        new AuditService(auditStore, new MutableClock(Instant.parse("2026-12-01T05:00:00Z"))));
    private UUID patientId;

    @BeforeEach
    void registerPatient() {
        patientId = patients.insert(Patient.create(UUID.randomUUID(), SyntheticPatients.NATIONAL_ID,
            SyntheticPatients.mildDetails()), PHYSICIAN).id();
    }

    private static MedicalHistoryInput input(List<String> chronic, List<AllergyInput> allergies, Long version) {
        return new MedicalHistoryInput(chronic, List.of(), List.of(), allergies, version);
    }

    private static AllergyInput allergy(AllergyType type, String substance) {
        return new AllergyInput(type, substance, null);
    }

    private List<FieldViolation> violations(MedicalHistoryInput input) {
        RequestValidationException[] captured = new RequestValidationException[1];
        assertThatThrownBy(() -> service.record(patientId, input, PHYSICIAN))
            .isInstanceOfSatisfying(RequestValidationException.class, ex -> captured[0] = ex);
        assertThat(service.get(patientId, PHYSICIAN).version()).as("nothing is stored").isZero();
        return captured[0].violations();
    }

    @Test
    void recordsEveryCategoryAndPutsDrugAllergiesFirst() {
        MedicalHistory saved = service.record(patientId, new MedicalHistoryInput(List.of("  Astım "), List.of("Zatürre"),
            List.of("Apandisit ameliyatı"), List.of(allergy(AllergyType.FOOD, "Fıstık"), allergy(AllergyType.OTHER, "Lateks"),
                new AllergyInput(AllergyType.DRUG, "Penisilin", " Döküntü ")), 0L), PHYSICIAN);

        assertThat(saved.entries(HistoryCategory.CHRONIC_CONDITION)).containsExactly("Astım");
        assertThat(saved.entries(HistoryCategory.PAST_ILLNESS)).containsExactly("Zatürre");
        assertThat(saved.entries(HistoryCategory.SURGERY)).containsExactly("Apandisit ameliyatı");
        assertThat(saved.allergies()).containsExactly(new Allergy(AllergyType.DRUG, "Penisilin", "Döküntü"),
            new Allergy(AllergyType.FOOD, "Fıstık", null), new Allergy(AllergyType.OTHER, "Lateks", null));
        assertThat(service.get(patientId, PHYSICIAN)).isEqualTo(saved);
    }

    @Test
    void neverRecordedHistoryIsDistinguishableFromAnEmptyOne() {
        assertThat(service.get(patientId, PHYSICIAN).lastUpdatedAt()).isNull();

        service.record(patientId, input(List.of(), List.of(), 0L), PHYSICIAN);

        assertThat(service.get(patientId, PHYSICIAN).lastUpdatedAt()).isNotNull();
        assertThat(service.get(patientId, PHYSICIAN).allergies()).isEmpty();
    }

    @Test
    void everyListAndTheVersionAreRequired() {
        assertThat(violations(new MedicalHistoryInput(null, null, null, null, null)))
            .extracting(FieldViolation::field)
            .containsExactlyInAnyOrder("chronicConditions", "previousIllnesses", "surgeries", "allergies", "version");
    }

    @Test
    void blankTooLongControlCharactersAndDuplicatesAreReportedPerItem() {
        assertThat(violations(input(List.of(" ", "x".repeat(501), "a\u0000b", "İnme", "inme"), List.of(), 0L)))
            .extracting(v -> v.field() + " " + v.code())
            .containsExactly("chronicConditions[0] NotBlank", "chronicConditions[1] Size", "chronicConditions[2] Pattern",
                "chronicConditions[4] Duplicate");
    }

    @Test
    void allergiesNeedATypeAndASubstance() {
        assertThat(violations(input(List.of(), java.util.Arrays.asList(null, allergy(null, "Polen"),
                allergy(AllergyType.DRUG, " "), allergy(AllergyType.FOOD, "Süt"), allergy(AllergyType.FOOD, "SÜT"),
                new AllergyInput(AllergyType.OTHER, "y".repeat(201), "z".repeat(1001))), 0L)))
            .extracting(v -> v.field() + " " + v.code())
            .containsExactly("allergies[0].type NotNull", "allergies[1].type NotNull", "allergies[2].substance NotBlank",
                "allergies[4] Duplicate", "allergies[5].substance Size", "allergies[5].notes Size");
    }

    @Test
    void listsAreBounded() {
        assertThat(violations(input(Collections.nCopies(201, "Astım"), List.of(), 0L)))
            .extracting(v -> v.field() + " " + v.code()).containsExactly("chronicConditions Size");
    }

    @Test
    void staleVersionIsRejectedAndTheStoredHistorySurvives() {
        service.record(patientId, input(List.of("Astım"), List.of(), 0L), PHYSICIAN);

        assertThatThrownBy(() -> service.record(patientId, input(List.of(), List.of(), 0L), PHYSICIAN))
            .isInstanceOf(ConcurrentUpdateException.class);
        assertThat(service.get(patientId, PHYSICIAN).entries(HistoryCategory.CHRONIC_CONDITION)).containsExactly("Astım");
    }

    @Test
    void unknownPatientIsNotFoundAndNotAudited() {
        UUID unknown = UUID.randomUUID();

        assertThatThrownBy(() -> service.get(unknown, PHYSICIAN)).isInstanceOf(PatientNotFoundException.class);
        assertThatThrownBy(() -> service.record(unknown, input(List.of(), List.of(), 0L), PHYSICIAN))
            .isInstanceOf(PatientNotFoundException.class);
        assertThat(auditStore.events()).isEmpty();
    }

    @Test
    void viewingIsAuditedWithoutMedicalContent() {
        service.record(patientId, input(List.of("Astım"), List.of(allergy(AllergyType.DRUG, "Penisilin")), 0L), PHYSICIAN);

        service.get(patientId, PHYSICIAN);

        assertThat(auditStore.events()).singleElement().satisfies(event -> {
            assertThat(event.resourceType()).isEqualTo(AuditResourceType.MEDICAL_RECORD);
            assertThat(event.resourceId()).isEqualTo(patientId);
            assertThat(event.details()).containsEntry("section", "HISTORY").containsEntry("patientId", patientId.toString());
            assertThat(event.details().toString()).doesNotContain("Astım").doesNotContain("Penisilin");
        });
    }
}
