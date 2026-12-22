package org.hmscommunity.inpatient.application;

import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.hmscommunity.common.DateRange;
import org.hmscommunity.inpatient.application.BedCapacity.DayCapacity;
import org.hmscommunity.inpatient.domain.BedStatus;

/** Yatak kapasitesi okuma modeli için port. Yalnızca kullanımdaki servisler ve hasta bilgisi içermeyen sayılar. */
public interface BedCapacityRepository {

    List<WardRow> wards();

    List<FloorRow> floors();

    /** Servis, kat ve odaya göre yatak sayıları. */
    List<BedRow> beds(Instant cleaningDelayedBefore);

    /** Servisin haritada bulunduğu katlar (servis alanı, oda veya yatak). */
    List<WardFloor> wardFloors();

    /** Aralıktaki her gün; {@code now} sonrasındaki günler dahil edilmez. */
    List<DayCapacity> trend(DateRange range, Instant now);

    record WardRow(UUID id, String name, UUID departmentId, String department) {
    }

    record FloorRow(UUID id, String building, String name, int level) {
    }

    /** @param delayedCleaning temizliği eşikten uzun süredir bekleyen yatak sayısı */
    record BedRow(UUID wardId, UUID roomId, String roomNumber, UUID floorId, BedStatus status, int count, int delayedCleaning) {
    }

    record WardFloor(UUID wardId, UUID floorId) {
    }
}
