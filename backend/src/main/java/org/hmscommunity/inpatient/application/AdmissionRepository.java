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

    /** #361 (US-23, V31): yatış nedeni ve sorumlu hekim yatışla birlikte yazılır. */
    UUID admit(UUID patientId, UUID bedId, String reason, UUID responsiblePhysicianId, AuthenticatedStaff actor);

    /** #361 (V31): taburcu özeti taburcuyla birlikte yazılır. */
    void discharge(UUID admissionId, String dischargeSummary, AuthenticatedStaff actor);

    /** #361 (V31): yatış sürerken neden düzeltilir veya hasta başka hekime devredilir. */
    void updateDetails(UUID admissionId, String reason, UUID responsiblePhysicianId, AuthenticatedStaff actor);

    /** Hekim kategorisinde (Hekim veya Doktor) ve hesabı açık personel mi (V31 admissions_details ile aynı kural). */
    boolean isSelectablePhysician(UUID staffMemberId);

    /** Sorumlu hekim olarak seçilebilecek personel, ada göre sıralı. */
    List<PhysicianChoice> physicians();

    record PhysicianChoice(UUID id, String displayName, String role) {
    }

    /**
     * OpenAPI {@code Admission}. Hemşirenin {@code PATIENT_VIEW} izni olmadığı için hasta adı yatış kaydıyla gelir.
     *
     * @param dischargedAt açık yatışta {@code null}
     */
    record Admission(UUID id, UUID patientId, String patientName, UUID wardId, String wardName, UUID bedId,
            String bedLabel, Instant admittedAt, String admittedBy, Instant dischargedAt, String dischargedBy,
            String reason, UUID responsiblePhysicianId, String responsiblePhysicianName, String dischargeSummary) {
    }
}
