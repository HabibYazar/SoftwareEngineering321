package org.hmscommunity.testsupport;

import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import org.hmscommunity.records.application.MedicationRepository;
import org.hmscommunity.records.domain.Medication;
import org.hmscommunity.security.AuthenticatedStaff;

/** Veritabanısız testlerde ilaç kalıcılığını taklit eden test dublörü. */
public class InMemoryMedications implements MedicationRepository {

    private final Map<UUID, Medication> medications = new ConcurrentHashMap<>();

    @Override
    public List<Medication> findByPatient(UUID patientId) {
        return medications.values().stream().filter(m -> m.patientId().equals(patientId)).toList();
    }

    @Override
    public Optional<Medication> find(UUID patientId, UUID medicationId) {
        return Optional.ofNullable(medications.get(medicationId)).filter(m -> m.patientId().equals(patientId));
    }

    @Override
    public Medication insert(Medication medication, AuthenticatedStaff actor) {
        medications.put(medication.id(), medication);
        return medication;
    }

    @Override
    public synchronized Optional<Medication> update(Medication m, AuthenticatedStaff actor) {
        if (find(m.patientId(), m.id()).filter(current -> current.version() == m.version()).isEmpty()) {
            return Optional.empty();
        }
        return Optional.of(insert(new Medication(m.id(), m.patientId(), m.name(), m.dosage(), m.startDate(), m.endDate(),
            m.notes(), m.version() + 1), actor));
    }
}
