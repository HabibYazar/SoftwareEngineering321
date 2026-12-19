package org.hmscommunity.testsupport;

import java.time.Instant;
import java.util.Collection;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.function.Predicate;
import org.hmscommunity.outpatient.DiagnosisRequiredException;
import org.hmscommunity.appointments.domain.AppointmentStatus;
import org.hmscommunity.outpatient.Encounter;
import org.hmscommunity.outpatient.EncounterDirectory;
import org.hmscommunity.outpatient.EncounterReference;
import org.hmscommunity.outpatient.EncounterRepository;
import org.hmscommunity.outpatient.EncounterStatus;
import org.hmscommunity.security.AuthenticatedStaff;

/** Veritabanısız testlerde muayeneleri taklit eden test dublörü. */
public class InMemoryEncounters implements EncounterDirectory, EncounterRepository {

    private final Map<UUID, Encounter> encounters = new ConcurrentHashMap<>();
    private final InMemoryAppointmentRepository appointments;
    /** #302: muayenenin tanılı kayıtlı notu var mı (veritabanında clinical_notes sorgusu). */
    private final Predicate<UUID> hasSavedDiagnosis;

    public InMemoryEncounters() {
        this(null, encounterId -> true);
    }

    public InMemoryEncounters(InMemoryAppointmentRepository appointments, Predicate<UUID> hasSavedDiagnosis) {
        this.appointments = appointments;
        this.hasSavedDiagnosis = hasSavedDiagnosis;
    }

    @Override
    public Optional<EncounterReference> find(UUID encounterId) {
        return findById(encounterId).map(Encounter::toReference);
    }

    @Override
    public Optional<Encounter> findById(UUID encounterId) {
        return Optional.ofNullable(encounters.get(encounterId));
    }

    @Override
    public Encounter start(UUID appointmentId, UUID patientId, UUID physicianId, Instant startedAt,
            AuthenticatedStaff actor) {
        if (appointments != null) {
            appointments.setStatus(appointmentId, AppointmentStatus.IN_EXAMINATION);
        }
        Encounter encounter = new Encounter(UUID.randomUUID(), appointmentId, patientId, physicianId,
            EncounterStatus.IN_EXAMINATION, startedAt, null);
        encounters.put(encounter.id(), encounter);
        return encounter;
    }

    @Override
    public Encounter complete(UUID encounterId, Instant completedAt, AuthenticatedStaff actor) {
        Encounter existing = encounters.get(encounterId);
        if (!hasSavedDiagnosis.test(encounterId)) {
            throw new DiagnosisRequiredException();
        }
        if (appointments != null) {
            appointments.setStatus(existing.appointmentId(), AppointmentStatus.COMPLETED);
        }
        Encounter completed = new Encounter(existing.id(), existing.appointmentId(), existing.patientId(),
            existing.physicianId(), EncounterStatus.COMPLETED, existing.startedAt(), completedAt);
        encounters.put(encounterId, completed);
        return completed;
    }

    public EncounterReference put(UUID patientId, UUID physicianId, boolean active) {
        Instant now = Instant.now();
        Encounter encounter = new Encounter(UUID.randomUUID(), UUID.randomUUID(), patientId, physicianId,
            active ? EncounterStatus.IN_EXAMINATION : EncounterStatus.COMPLETED, now, active ? null : now);
        encounters.put(encounter.id(), encounter);
        return encounter.toReference();
    }

    public void complete(EncounterReference encounter) {
        Encounter existing = encounters.get(encounter.id());
        Instant startedAt = existing != null ? existing.startedAt() : Instant.now();
        encounters.put(encounter.id(), new Encounter(encounter.id(), encounter.appointmentId(),
            encounter.patientId(), encounter.physicianId(), EncounterStatus.COMPLETED, startedAt, Instant.now()));
    }

    public Collection<Encounter> all() {
        return encounters.values();
    }
}
