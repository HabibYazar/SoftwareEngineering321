package org.hmscommunity.records.application;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.hmscommunity.common.web.FieldViolation;
import org.hmscommunity.common.web.RequestValidationException;
import org.hmscommunity.outpatient.EncounterReference;
import org.hmscommunity.records.domain.ClinicalNote;
import org.hmscommunity.security.AuthenticatedStaff;
import org.hmscommunity.security.StaffRole;
import org.hmscommunity.security.audit.AuditResourceType;
import org.hmscommunity.security.audit.AuditService;
import org.hmscommunity.testsupport.InMemoryClinicalNotes;
import org.hmscommunity.testsupport.InMemoryEncounters;
import org.hmscommunity.testsupport.MutableClock;
import org.hmscommunity.testsupport.RecordingAuditEventStore;
import org.junit.jupiter.api.Test;
import org.springframework.security.access.AccessDeniedException;

/** US-17.1 (#119): muayene notu ve tanı kuralları. */
class ClinicalNoteServiceTest {

    private static final UUID PHYSICIAN_ID = UUID.randomUUID();
    private static final UUID PATIENT_ID = UUID.randomUUID();
    private static final AuthenticatedStaff PHYSICIAN =
        new AuthenticatedStaff(UUID.randomUUID(), "test.physician", StaffRole.PHYSICIAN, UUID.randomUUID());
    private static final AuthenticatedStaff OTHER_PHYSICIAN =
        new AuthenticatedStaff(UUID.randomUUID(), "test.other", StaffRole.PHYSICIAN, UUID.randomUUID());
    private static final AuthenticatedStaff ADMINISTRATOR =
        new AuthenticatedStaff(UUID.randomUUID(), "test.administrator", StaffRole.ADMINISTRATOR, UUID.randomUUID());
    private static final ClinicalNoteInput VALID =
        new ClinicalNoteInput(" Sentetik öksürük ", "Sentetik bulgu", "Sentetik tanı", null);

    private final InMemoryEncounters encounters = new InMemoryEncounters();
    private final InMemoryClinicalNotes notes = new InMemoryClinicalNotes();
    private final RecordingAuditEventStore auditStore = new RecordingAuditEventStore();
    private final ClinicalNoteService service = new ClinicalNoteService(notes, encounters, notes, ClinicalNoteServiceTest::staffId,
        new AuditService(auditStore, new MutableClock(Instant.parse("2026-12-01T05:00:00Z"))));
    private final EncounterReference encounter = encounters.put(PATIENT_ID, PHYSICIAN_ID, true);

    private static Optional<UUID> staffId(UUID accountId) {
        if (accountId.equals(PHYSICIAN.accountId())) {
            return Optional.of(PHYSICIAN_ID);
        }
        return accountId.equals(OTHER_PHYSICIAN.accountId()) ? Optional.of(UUID.randomUUID()) : Optional.empty();
    }

    private List<String> violations(ClinicalNoteInput input) {
        RequestValidationException[] captured = new RequestValidationException[1];
        assertThatThrownBy(() -> service.save(encounter.id(), input, PHYSICIAN))
            .isInstanceOfSatisfying(RequestValidationException.class, ex -> captured[0] = ex);
        assertThat(notes.find(encounter.id())).isEmpty();
        return captured[0].violations().stream().map((FieldViolation v) -> v.field() + " " + v.code()).toList();
    }

    @Test
    void noteIsLinkedToTheEncounterAndItsPatient() {
        ClinicalNoteView saved = service.save(encounter.id(), VALID, PHYSICIAN);

        ClinicalNote note = saved.note();
        assertThat(note.encounterId()).isEqualTo(encounter.id());
        assertThat(note.patientId()).isEqualTo(PATIENT_ID);
        assertThat(note.complaint()).isEqualTo("Sentetik öksürük");
        assertThat(note.diagnosis()).isEqualTo("Sentetik tanı");
        assertThat(note.icd10Code()).isNull();
        assertThat(saved.editable()).isTrue();
        assertThat(service.get(encounter.id(), PHYSICIAN).note()).isEqualTo(note);
    }

    @Test
    void noteCanBeCorrectedWhileTheExaminationIsActive() {
        service.save(encounter.id(), VALID, PHYSICIAN);

        service.save(encounter.id(), new ClinicalNoteInput("Yeni şikâyet", "Yeni bulgu", "Yeni tanı", null), PHYSICIAN);

        assertThat(service.get(encounter.id(), PHYSICIAN).note().complaint()).isEqualTo("Yeni şikâyet");
    }

    @Test
    void completedExaminationIsReadOnlyButStillReadable() {
        service.save(encounter.id(), VALID, PHYSICIAN);
        encounters.complete(encounter);

        assertThatThrownBy(() -> service.save(encounter.id(), new ClinicalNoteInput("x", "y", "z", null), PHYSICIAN))
            .isInstanceOfSatisfying(RecordLockedException.class, ex -> assertThat(ex.code()).isEqualTo("RECORD_LOCKED"));

        ClinicalNoteView view = service.get(encounter.id(), PHYSICIAN);
        assertThat(view.editable()).isFalse();
        assertThat(view.note().complaint()).isEqualTo("Sentetik öksürük");
    }

    @Test
    void onlyTheAssignedPhysicianMayWrite() {
        for (AuthenticatedStaff other : List.of(OTHER_PHYSICIAN, ADMINISTRATOR)) {
            assertThatThrownBy(() -> service.save(encounter.id(), VALID, other)).isInstanceOf(AccessDeniedException.class);
        }
        assertThat(notes.find(encounter.id())).isEmpty();
    }

    @Test
    void icd10CodeIsTakenFromThePredefinedSubset() {
        ClinicalNote coded = service.save(encounter.id(), new ClinicalNoteInput("a", "b", null, " i10 "), PHYSICIAN).note();
        assertThat(coded.icd10Code()).isEqualTo("I10");
        assertThat(coded.diagnosis()).isEqualTo("Esansiyel (primer) hipertansiyon");

        ClinicalNote both = service.save(encounter.id(), new ClinicalNoteInput("a", "b", "Serbest tanı", "J00"), PHYSICIAN).note();
        assertThat(both.diagnosis()).isEqualTo("Serbest tanı");
        assertThat(both.icd10Code()).isEqualTo("J00");
    }

    @Test
    void codesOutsideTheSubsetAreRejected() {
        assertThat(violations(new ClinicalNoteInput("a", "b", "Tanı", "Z99.9"))).containsExactly("icd10Code NotAllowed");
    }

    @Test
    void requiredFieldsAndLimitsAreValidated() {
        assertThat(violations(new ClinicalNoteInput(null, " ", null, null)))
            .containsExactly("complaint NotBlank", "findings NotBlank", "diagnosis NotBlank");
        assertThat(violations(new ClinicalNoteInput("x".repeat(2001), "x".repeat(4001), "x".repeat(1001), null)))
            .containsExactly("complaint Size", "findings Size", "diagnosis Size");
    }

    @Test
    void unknownEncounterAndMissingNoteAreNotFound() {
        assertThatThrownBy(() -> service.save(UUID.randomUUID(), VALID, PHYSICIAN)).isInstanceOf(EncounterNotFoundException.class);
        assertThatThrownBy(() -> service.get(UUID.randomUUID(), PHYSICIAN)).isInstanceOf(EncounterNotFoundException.class);
        assertThatThrownBy(() -> service.get(encounter.id(), PHYSICIAN)).isInstanceOf(ClinicalNoteNotFoundException.class);
        assertThat(auditStore.events()).isEmpty();
    }

    @Test
    void viewingIsAuditedWithoutMedicalContent() {
        service.save(encounter.id(), VALID, PHYSICIAN);

        service.get(encounter.id(), OTHER_PHYSICIAN);

        assertThat(auditStore.events()).singleElement().satisfies(event -> {
            assertThat(event.resourceType()).isEqualTo(AuditResourceType.MEDICAL_RECORD);
            assertThat(event.resourceId()).isEqualTo(encounter.id());
            assertThat(event.details()).containsEntry("section", "CLINICAL_NOTE")
                .containsEntry("patientId", PATIENT_ID.toString());
            assertThat(event.details().toString()).doesNotContain("Sentetik");
        });
    }
}
