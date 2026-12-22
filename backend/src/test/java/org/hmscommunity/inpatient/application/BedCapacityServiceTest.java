package org.hmscommunity.inpatient.application;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.List;
import java.util.UUID;
import org.hmscommunity.common.DateRange;
import org.hmscommunity.inpatient.application.BedCapacity.CapacityAlert;
import org.hmscommunity.inpatient.application.BedCapacity.DayCapacity;
import org.hmscommunity.inpatient.application.BedCapacity.Severity;
import org.hmscommunity.inpatient.domain.BedStatus;
import org.junit.jupiter.api.Test;

class BedCapacityServiceTest {

    private static final UUID FULL = UUID.randomUUID();
    private static final UUID CALM = UUID.randomUUID();
    private static final UUID EMPTY = UUID.randomUUID();
    private static final UUID DEPARTMENT = UUID.randomUUID();
    private static final UUID FLOOR = UUID.randomUUID();
    private static final UUID ROOM = UUID.randomUUID();

    private static final BedCapacityRepository REPOSITORY = new BedCapacityRepository() {
        @Override
        public List<WardRow> wards() {
            return List.of(new WardRow(FULL, "Full", DEPARTMENT, "Cardiology"), new WardRow(CALM, "Calm", DEPARTMENT, "Cardiology"),
                new WardRow(EMPTY, "Empty", null, null));
        }

        @Override
        public List<FloorRow> floors() {
            return List.of(new FloorRow(FLOOR, "Main", "Ground", 0));
        }

        @Override
        public List<BedRow> beds(Instant cleaningDelayedBefore) {
            assertThat(cleaningDelayedBefore).isEqualTo("2026-12-21T08:00:00Z");
            return List.of(new BedRow(FULL, ROOM, "101", FLOOR, BedStatus.OCCUPIED, 3, 0),
                new BedRow(FULL, ROOM, "101", FLOOR, BedStatus.CLEANING, 1, 1),
                new BedRow(CALM, null, null, null, BedStatus.AVAILABLE, 3, 0),
                new BedRow(CALM, null, null, null, BedStatus.OUT_OF_SERVICE, 1, 0));
        }

        @Override
        public List<WardFloor> wardFloors() {
            return List.of(new WardFloor(FULL, FLOOR));
        }

        @Override
        public List<DayCapacity> trend(DateRange range, Instant now) {
            return List.of();
        }
    };

    private final BedCapacity capacity = new BedCapacityService(REPOSITORY, () -> ZoneId.of("Europe/Istanbul"),
        Clock.fixed(Instant.parse("2026-12-21T10:00:00Z"), ZoneOffset.UTC)).snapshot();

    @Test
    void everyBreakdownAddsUpToTheSameTotal() {
        assertThat(capacity.totals()).isEqualTo(new BedCounts(8, 3, 3, 1, 1, 37.5));
        assertThat(capacity.wards()).extracting(ward -> ward.beds().total()).containsExactly(4, 4, 0);
        assertThat(capacity.departments()).extracting(department -> department.name() + " " + department.beds().total())
            .containsExactly("Cardiology 8", "null 0");
        assertThat(capacity.floors()).extracting(floor -> floor.beds().total()).containsExactly(4, 4);
        assertThat(capacity.floors().get(1).id()).as("beds that are not on a map").isNull();
        assertThat(capacity.rooms()).singleElement().satisfies(room -> assertThat(room.beds()).isEqualTo(new BedCounts(4, 0, 3, 1, 0, 75.0)));
        assertThat(capacity.wards().get(2).beds().occupancyRate()).as("no beds, no rate").isNull();
    }

    @Test
    void alertsAreOrderedBySeverity() {
        assertThat(capacity.alerts()).containsExactly(new CapacityAlert("WARD_FULL", Severity.CRITICAL, FULL, "Full", 0),
            new CapacityAlert("CLEANING_DELAYED", Severity.WARNING, FULL, "Full", 1),
            new CapacityAlert("BEDS_OUT_OF_SERVICE", Severity.INFO, CALM, "Calm", 1));
    }
}
