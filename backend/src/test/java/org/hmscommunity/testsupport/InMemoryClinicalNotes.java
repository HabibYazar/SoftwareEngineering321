package org.hmscommunity.testsupport;

import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import org.hmscommunity.records.application.ClinicalNoteRepository;
import org.hmscommunity.records.application.Icd10Catalog;
import org.hmscommunity.records.domain.ClinicalNote;
import org.hmscommunity.records.domain.Icd10Code;
import org.hmscommunity.security.AuthenticatedStaff;

/** Veritabanısız testlerde muayene notlarını ve küçük bir ICD-10 kataloğunu taklit eden test dublörü. */
public class InMemoryClinicalNotes implements ClinicalNoteRepository, Icd10Catalog {

    private static final List<Icd10Code> CODES =
        List.of(new Icd10Code("I10", "Esansiyel (primer) hipertansiyon"), new Icd10Code("J00", "Akut nazofarenjit"));

    private final Map<UUID, ClinicalNote> notes = new ConcurrentHashMap<>();

    @Override
    public Optional<ClinicalNote> find(UUID encounterId) {
        return Optional.ofNullable(notes.get(encounterId));
    }

    @Override
    public ClinicalNote save(ClinicalNote note, AuthenticatedStaff actor) {
        ClinicalNote saved = new ClinicalNote(note.encounterId(), note.patientId(), note.complaint(), note.findings(),
            note.diagnosis(), note.icd10Code(), Instant.now());
        notes.put(note.encounterId(), saved);
        return saved;
    }

    /** #302: tanısı boş olmayan kayıtlı not var mı. */
    public boolean hasSavedDiagnosis(UUID encounterId) {
        return find(encounterId).map(note -> note.diagnosis() != null && !note.diagnosis().isBlank()).orElse(false);
    }

    @Override
    public List<Icd10Code> active() {
        return CODES;
    }

    @Override
    public Optional<Icd10Code> findActive(String code) {
        return CODES.stream().filter(candidate -> candidate.code().equals(code)).findFirst();
    }
}
