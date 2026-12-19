package org.hmscommunity.inpatient.application;

import java.time.Instant;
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

    void changeStatus(UUID bedId, BedStatus status, String statusReason, AuthenticatedStaff actor);

    /** Temizlik bekleyen yataklar, en uzun bekleyen önce (kullanımdaki servislerde). */
    List<CleaningItem> cleaningWorklist();

    record WardInfo(UUID id, String name, boolean active) {
    }

    record BedInfo(UUID id, UUID wardId, String label, BedStatus status, String statusReason, Instant statusChangedAt,
            long version) {
    }

    record CleaningItem(UUID bedId, String label, UUID wardId, String wardName, Instant waitingSince) {
    }
}
