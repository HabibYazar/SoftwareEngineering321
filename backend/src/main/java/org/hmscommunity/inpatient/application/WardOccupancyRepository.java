package org.hmscommunity.inpatient.application;

import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.hmscommunity.inpatient.domain.BedStatus;

/** US-22 (#168): servis ve yatak doluluğu. Hasta kimliği veya yatış bilgisi içermez. */
public interface WardOccupancyRepository {

    /** Servisler ada, yataklar etikete göre sıralı. {@code includeClosed} kapalı servisleri de ekler (yönetim). */
    List<Ward> list(boolean includeClosed);

    /** @param departmentId servisin bağlı olduğu bölüm; bağ kurulmadıysa {@code null} */
    record Ward(UUID id, String name, boolean active, UUID departmentId, String department, List<Bed> beds) {
    }

    /**
     * @param statusReason yalnızca durumu gerekçeli olan yatakta (ör. kullanım dışı) dolu
     * @param room yatağın haritada içinde durduğu oda; yerleştirilmediyse {@code null}
     */
    record Bed(UUID id, String label, BedStatus status, String statusReason, Instant statusChangedAt, long version, String room) {

        /** V15 uyumluluğu: yalnızca {@code OCCUPIED} için true. */
        public boolean occupied() {
            return status == BedStatus.OCCUPIED;
        }
    }
}
