package org.hmscommunity.inpatient.application;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.hmscommunity.common.DateRange;
import org.hmscommunity.common.HospitalTime;
import org.hmscommunity.inpatient.application.BedCapacity.CapacityAlert;
import org.hmscommunity.inpatient.application.BedCapacity.DepartmentCapacity;
import org.hmscommunity.inpatient.application.BedCapacity.FloorCapacity;
import org.hmscommunity.inpatient.application.BedCapacity.RoomCapacity;
import org.hmscommunity.inpatient.application.BedCapacity.Severity;
import org.hmscommunity.inpatient.application.BedCapacity.WardCapacity;
import org.hmscommunity.inpatient.application.BedCapacityRepository.BedRow;
import org.hmscommunity.inpatient.application.BedCapacityRepository.WardFloor;
import org.hmscommunity.inpatient.application.BedCapacityRepository.WardRow;
import org.hmscommunity.inpatient.domain.BedStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** Yatak kapasitesi, doluluk eğilimi ve kapasite uyarıları (yatak kapasitesi, servis doluluğu, gösterge paneli). */
@Service
public class BedCapacityService {

    /** Bu oran ve üstündeki servis "neredeyse dolu" sayılır. */
    static final double NEARLY_FULL_RATE = 85;
    static final Duration CLEANING_TARGET = Duration.ofHours(2);

    private final BedCapacityRepository repository;
    private final HospitalTime hospitalTime;
    private final Clock clock;

    BedCapacityService(BedCapacityRepository repository, HospitalTime hospitalTime, Clock clock) {
        this.repository = repository;
        this.hospitalTime = hospitalTime;
        this.clock = clock;
    }

    @Transactional(readOnly = true)
    public BedCapacity capacity(LocalDate from, LocalDate to) {
        ZoneId zone = hospitalTime.zone();
        Instant now = clock.instant();
        DateRange range = DateRange.of(from, to, now.atZone(zone).toLocalDate(), zone);
        return build(range, now, repository.trend(range, now));
    }

    /** Yalnızca şu anki sayılar ve uyarılar; gün gün eğilim boştur (gösterge paneli). */
    @Transactional(readOnly = true)
    public BedCapacity snapshot() {
        ZoneId zone = hospitalTime.zone();
        Instant now = clock.instant();
        LocalDate today = now.atZone(zone).toLocalDate();
        return build(new DateRange(today, today, zone), now, List.of());
    }

    private BedCapacity build(DateRange range, Instant now, List<BedCapacity.DayCapacity> trend) {
        List<WardRow> wards = repository.wards();
        List<BedRow> beds = repository.beds(now.minus(CLEANING_TARGET));
        Map<UUID, List<UUID>> wardFloors = new HashMap<>();
        for (WardFloor link : repository.wardFloors()) {
            wardFloors.computeIfAbsent(link.wardId(), id -> new ArrayList<>()).add(link.floorId());
        }

        BedCounts totals = BedCounts.EMPTY;
        Map<UUID, BedCounts> byWard = new HashMap<>();
        Map<UUID, BedCounts> byFloor = new HashMap<>();
        Map<UUID, RoomCapacity> rooms = new LinkedHashMap<>();
        Map<UUID, Integer> delayed = new HashMap<>();
        for (BedRow row : beds) {
            totals = totals.plus(row.status(), row.count());
            byWard.merge(row.wardId(), BedCounts.EMPTY.plus(row.status(), row.count()), (sum, one) -> sum.plus(row.status(), row.count()));
            byFloor.merge(row.floorId(), BedCounts.EMPTY.plus(row.status(), row.count()), (sum, one) -> sum.plus(row.status(), row.count()));
            delayed.merge(row.wardId(), row.delayedCleaning(), Integer::sum);
            if (row.roomId() != null) {
                BedCounts current = rooms.containsKey(row.roomId()) ? rooms.get(row.roomId()).beds() : BedCounts.EMPTY;
                rooms.put(row.roomId(), new RoomCapacity(row.roomId(), row.roomNumber(), row.wardId(), row.floorId(),
                    current.plus(row.status(), row.count())));
            }
        }

        List<WardCapacity> wardCapacities = wards.stream()
            .map(ward -> new WardCapacity(ward.id(), ward.name(), ward.departmentId(), ward.department(),
                wardFloors.getOrDefault(ward.id(), List.of()), byWard.getOrDefault(ward.id(), BedCounts.EMPTY)))
            .toList();
        List<FloorCapacity> floors = new ArrayList<>(repository.floors().stream()
            .map(floor -> new FloorCapacity(floor.id(), floor.building(), floor.name(), floor.level(),
                byFloor.getOrDefault(floor.id(), BedCounts.EMPTY)))
            .toList());
        if (byFloor.containsKey(null)) {
            floors.add(new FloorCapacity(null, null, null, null, byFloor.get(null)));
        }
        return new BedCapacity(range.from(), range.to(), now, totals, wardCapacities, departments(wardCapacities), floors,
            rooms.values().stream().sorted(Comparator.comparing(RoomCapacity::number)).toList(), trend, alerts(wardCapacities, delayed));
    }

    private static List<DepartmentCapacity> departments(List<WardCapacity> wards) {
        Map<UUID, DepartmentCapacity> result = new LinkedHashMap<>();
        for (WardCapacity ward : wards) {
            BedCounts current = result.containsKey(ward.departmentId()) ? result.get(ward.departmentId()).beds() : BedCounts.EMPTY;
            result.put(ward.departmentId(), new DepartmentCapacity(ward.departmentId(), ward.department(), current
                .plus(BedStatus.AVAILABLE, ward.beds().available())
                .plus(BedStatus.OCCUPIED, ward.beds().occupied())
                .plus(BedStatus.CLEANING, ward.beds().cleaning())
                .plus(BedStatus.OUT_OF_SERVICE, ward.beds().outOfService())));
        }
        return List.copyOf(result.values());
    }

    private static List<CapacityAlert> alerts(List<WardCapacity> wards, Map<UUID, Integer> delayedCleaning) {
        List<CapacityAlert> alerts = new ArrayList<>();
        for (WardCapacity ward : wards) {
            BedCounts beds = ward.beds();
            if (beds.total() == 0) {
                continue;
            }
            if (beds.available() == 0) {
                alerts.add(new CapacityAlert("WARD_FULL", Severity.CRITICAL, ward.id(), ward.name(), 0));
            } else if (beds.occupancyRate() >= NEARLY_FULL_RATE) {
                alerts.add(new CapacityAlert("WARD_NEARLY_FULL", Severity.WARNING, ward.id(), ward.name(), beds.available()));
            }
            int delayed = delayedCleaning.getOrDefault(ward.id(), 0);
            if (delayed > 0) {
                alerts.add(new CapacityAlert("CLEANING_DELAYED", Severity.WARNING, ward.id(), ward.name(), delayed));
            }
            if (beds.outOfService() > 0) {
                alerts.add(new CapacityAlert("BEDS_OUT_OF_SERVICE", Severity.INFO, ward.id(), ward.name(), beds.outOfService()));
            }
        }
        alerts.sort(Comparator.comparing(CapacityAlert::severity));
        return List.copyOf(alerts);
    }
}
