package org.hmscommunity.inpatient.application;

import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.hmscommunity.inpatient.domain.BedStatus;
import org.hmscommunity.security.AuthenticatedStaff;

/**
 * US-24 (#315): servis ve yatak yönetimi için port (V19). Yetki, durum geçişi, gerekçe ve denetim kuralları
 * veritabanı tetikleyicilerindedir; uygulama aynı kuralları önce anlaşılır hata için denetler.
 */
public interface WardRepository {

    Optional<WardInfo> findWard(UUID wardId);

    /** Türkçe büyük/küçük harf duyarsız. */
    boolean wardNameTaken(String name, UUID exceptWardId);

    UUID createWard(String name, AuthenticatedStaff actor);

    void updateWard(UUID wardId, String name, boolean active, AuthenticatedStaff actor);

    Optional<BedInfo> findBed(UUID bedId);

    boolean bedLabelTaken(UUID wardId, String label, UUID exceptBedId);

    UUID createBed(UUID wardId, String label, BedStatus status, String statusReason, AuthenticatedStaff actor);

    /** İyimser kilitle ad ve servis değişir; sürüm eşleşmezse {@code false}. */
    boolean updateBed(UUID bedId, UUID wardId, String label, long version, AuthenticatedStaff actor);

    void deleteBed(UUID bedId, AuthenticatedStaff actor);

    /**
     * Changes the status. #361 (V30): the maintenance plan of an OUT_OF_SERVICE bed is stored with it; null fields
     * mean no responsible person or date. Leaving OUT_OF_SERVICE removes the plan in the database.
     */
    void changeStatus(UUID bedId, BedStatus status, String statusReason, UUID maintenanceResponsibleId,
            LocalDate maintenanceDueOn, AuthenticatedStaff actor);

    /** #361 (V30): a registered staff member without a deactivated account ({@code hms_is_active_staff}). */
    boolean isAssignableStaff(UUID staffMemberId);

    /** #361 (V30): out-of-service beds of wards in use; beds with a date first, the earliest date first. */
    List<MaintenanceItem> maintenanceWorklist();

    /** #361: staff members who can be made responsible for a repair, by name. */
    List<StaffChoice> maintenanceStaff();

    /** Temizlik bekleyen yataklar, en uzun bekleyen önce (kullanımdaki servislerde). */
    List<CleaningItem> cleaningWorklist();

    record WardInfo(UUID id, String name, boolean active) {
    }

    record BedInfo(UUID id, UUID wardId, String label, BedStatus status, String statusReason, Instant statusChangedAt,
            long version, UUID maintenanceResponsibleId, LocalDate maintenanceDueOn) {

        public BedInfo(UUID id, UUID wardId, String label, BedStatus status, String statusReason, Instant statusChangedAt,
                long version) {
            this(id, wardId, label, status, statusReason, statusChangedAt, version, null, null);
        }
    }

    /** #361: one bed of the maintenance worklist; responsible name and role are null when nobody is assigned. */
    record MaintenanceItem(UUID bedId, String label, UUID wardId, String wardName, String statusReason, Instant since,
            UUID responsibleId, String responsibleName, String responsibleRole, LocalDate dueOn) {
    }

    /** #361: a staff member who can be assigned; {@code role} is the API role name. */
    record StaffChoice(UUID id, String displayName, String role) {
    }

    record CleaningItem(UUID bedId, String label, UUID wardId, String wardName, Instant waitingSince) {
    }
}
