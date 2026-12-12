package org.hmscommunity.outpatient;

import java.time.Instant;
import java.util.Optional;
import java.util.UUID;
import org.hmscommunity.security.AuthenticatedStaff;

/** US-15 (#108): muayene başlatma ve tamamlama kalıcılık portu. */
public interface EncounterRepository {

    Optional<Encounter> findById(UUID encounterId);

    Encounter start(UUID appointmentId, UUID patientId, UUID physicianId, Instant startedAt, AuthenticatedStaff actor);

    Encounter complete(UUID encounterId, Instant completedAt, AuthenticatedStaff actor);
}
