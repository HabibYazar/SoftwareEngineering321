package org.hmscommunity.testsupport;

import java.util.Comparator;
import java.util.List;
import java.util.UUID;
import org.hmscommunity.records.application.ExaminationHistoryRepository;
import org.hmscommunity.records.application.ExaminationSummary;
import org.hmscommunity.records.domain.ClinicalNote;

/** Veritabanısız testlerde hastanın geçmiş muayenelerini taklit eden test dublörü. */
public class InMemoryExaminationHistoryRepository implements ExaminationHistoryRepository {

    private final InMemoryEncounters encounters;
    private final InMemoryClinicalNotes notes;

    public InMemoryExaminationHistoryRepository(InMemoryEncounters encounters, InMemoryClinicalNotes notes) {
        this.encounters = encounters;
        this.notes = notes;
    }

    @Override
    public List<ExaminationSummary> findByPatient(UUID patientId) {
        return encounters.all().stream()
            .filter(encounter -> encounter.patientId().equals(patientId))
            .sorted(Comparator.comparing(org.hmscommunity.outpatient.Encounter::startedAt).reversed()
                .thenComparing(org.hmscommunity.outpatient.Encounter::id, Comparator.reverseOrder()))
            .map(encounter -> {
                ClinicalNote note = notes.find(encounter.id()).orElse(null);
                return new ExaminationSummary(
                    encounter.id(),
                    encounter.appointmentId(),
                    encounter.patientId(),
                    encounter.physicianId(),
                    "Dr. Deneme Hekim",
                    encounter.status(),
                    // Dublörde randevu saati yoktur; ziyaret tarihi yerine başlangıç kullanılır.
                    encounter.startedAt(),
                    encounter.startedAt(),
                    encounter.completedAt(),
                    note != null ? note.diagnosis() : null,
                    note != null ? note.icd10Code() : null,
                    note != null);
            })
            .toList();
    }
}
