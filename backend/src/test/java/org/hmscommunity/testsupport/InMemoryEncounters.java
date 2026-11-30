package org.hmscommunity.testsupport;

import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import org.hmscommunity.outpatient.EncounterDirectory;
import org.hmscommunity.outpatient.EncounterReference;

/** Veritabanısız testlerde muayeneleri taklit eden test dublörü. */
public class InMemoryEncounters implements EncounterDirectory {

    private final Map<UUID, EncounterReference> encounters = new ConcurrentHashMap<>();

    @Override
    public Optional<EncounterReference> find(UUID encounterId) {
        return Optional.ofNullable(encounters.get(encounterId));
    }

    public EncounterReference put(UUID patientId, UUID physicianId, boolean active) {
        EncounterReference encounter = new EncounterReference(UUID.randomUUID(), UUID.randomUUID(), patientId, physicianId, active);
        encounters.put(encounter.id(), encounter);
        return encounter;
    }

    public void complete(EncounterReference encounter) {
        encounters.put(encounter.id(), new EncounterReference(encounter.id(), encounter.appointmentId(),
            encounter.patientId(), encounter.physicianId(), false));
    }
}
