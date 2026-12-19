package org.hmscommunity.inpatient.application;

import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.hmscommunity.security.AuthenticatedStaff;

/**
 * US-23 (#299): yatış ve taburcu için port (V18, V19). Zaman ve işlemi yapan personel veritabanında belirlenir;
 * yatışta yatak OCCUPIED, taburcuda CLEANING olur (backend yatak durumunu kendisi yazmaz).
 */
public interface AdmissionRepository {

    /** Açık yatışlar, servis adı ve yatak etiketine göre sıralı. */
    List<Admission> openAdmissions();

    Optional<Admission> find(UUID admissionId);

    boolean bedExists(UUID bedId);

    UUID admit(UUID patientId, UUID bedId, AuthenticatedStaff actor);

    void discharge(UUID admissionId, AuthenticatedStaff actor);

    /**
     * OpenAPI {@code Admission}. Hemşirenin {@code PATIENT_VIEW} izni olmadığı için hasta adı yatış kaydıyla gelir.
     *
     * @param dischargedAt açık yatışta {@code null}
     */
    record Admission(UUID id, UUID patientId, String patientName, UUID wardId, String wardName, UUID bedId,
            String bedLabel, Instant admittedAt, String admittedBy, Instant dischargedAt, String dischargedBy) {
    }
}
