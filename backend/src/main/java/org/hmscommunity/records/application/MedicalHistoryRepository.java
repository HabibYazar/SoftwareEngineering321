package org.hmscommunity.records.application;

import java.util.Optional;
import java.util.UUID;
import org.hmscommunity.records.domain.MedicalHistory;
import org.hmscommunity.security.AuthenticatedStaff;

/** Tıbbi geçmiş kalıcılığı için port (V7 migration'ı). Değişikliklerin denetim kaydını veritabanı üretir. */
public interface MedicalHistoryRepository {

    Optional<MedicalHistory> find(UUID patientId);

    /**
     * Kaydı verilen haliyle değiştirir; artık listede olmayan satırlar silinmez, kaldırıldı olarak işaretlenir.
     *
     * @param history {@code version} alanı istemcinin okuduğu sürümdür; kayıt o zamandan beri değiştiyse
     *     {@link org.hmscommunity.common.web.ConcurrentUpdateException} fırlatılır ve hiçbir şey yazılmaz
     */
    MedicalHistory replace(MedicalHistory history, AuthenticatedStaff actor);
}
