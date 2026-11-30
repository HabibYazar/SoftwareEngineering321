package org.hmscommunity.records.application;

import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.hmscommunity.records.domain.Medication;
import org.hmscommunity.security.AuthenticatedStaff;

/** İlaç kalıcılığı için port (V9 migration'ı). */
public interface MedicationRepository {

    List<Medication> findByPatient(UUID patientId);

    /** İlaç yalnızca kendi hastasının altında bulunur. */
    Optional<Medication> find(UUID patientId, UUID medicationId);

    Medication insert(Medication medication, AuthenticatedStaff actor);

    /** {@code version} alanı istemcinin okuduğu sürümdür; kayıt değiştiyse boş döner ve hiçbir şey yazılmaz. */
    Optional<Medication> update(Medication medication, AuthenticatedStaff actor);
}
