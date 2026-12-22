package org.hmscommunity.inpatient.application;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.hmscommunity.common.web.FieldViolation;
import org.hmscommunity.inpatient.application.FacilityMap.ElementInput;
import org.hmscommunity.inpatient.application.FacilityMap.ElementType;
import org.hmscommunity.inpatient.application.FacilityMap.Point;
import org.hmscommunity.inpatient.application.FacilityMap.Shape;
import org.hmscommunity.inpatient.application.FacilityMapLayout.PlacedElement;
import org.hmscommunity.inpatient.application.FacilityMapLayout.References;
import org.junit.jupiter.api.Test;

class FacilityMapLayoutTest {

    private static final UUID WARD = UUID.randomUUID();
    private static final UUID OTHER_WARD = UUID.randomUUID();
    private static final UUID DEPARTMENT = UUID.randomUUID();
    private static final UUID BED = UUID.randomUUID();
    private static final UUID FAR_BED = UUID.randomUUID();
    private static final UUID ROOM = UUID.randomUUID();
    private static final References REFERENCES =
        new References(Set.of(WARD, OTHER_WARD), Set.of(DEPARTMENT), Map.of(BED, WARD, FAR_BED, WARD), Set.of(FAR_BED), Set.of());

    private final List<FieldViolation> violations = new ArrayList<>();

    private static ElementInput room(UUID id, UUID ward, String number, int x) {
        return new ElementInput(id, ElementType.ROOM, null, number, null, null, ward, null, null, x, 0, 10, 10, null, null);
    }

    private static ElementInput polygonRoom(UUID id, UUID ward, String number, List<Point> points) {
        return new ElementInput(id, ElementType.ROOM, Shape.POLYGON, number, null, null, ward, null, null, null, null, null, null, points,
            null);
    }

    private static ElementInput bed(UUID bedId, int x) {
        return bed(bedId, x, 2, null);
    }

    private static ElementInput bed(UUID bedId, int x, int y, Integer rotation) {
        return new ElementInput(null, ElementType.BED, Shape.POLYGON, "ignored", "WARD", "#ffffff", null, null, bedId, x, y, 3, 4, null,
            rotation);
    }

    private static ElementInput zone(String category, String label, UUID ward, UUID department) {
        return new ElementInput(null, ElementType.ZONE, Shape.POLYGON, label, category, null, ward, department, null, null, null, null,
            null, List.of(new Point(0, 0), new Point(20, 0), new Point(20, 10), new Point(0, 10)), null);
    }

    private static ElementInput space(String category, String label) {
        return new ElementInput(null, ElementType.SPACE, Shape.RECTANGLE, label, category, null, null, null, null, 0, 12, 30, 3, null, null);
    }

    private static List<Point> points(double... coordinates) {
        List<Point> points = new ArrayList<>();
        for (int index = 0; index < coordinates.length; index += 2) {
            points.add(new Point(coordinates[index], coordinates[index + 1]));
        }
        return points;
    }

    private List<PlacedElement> place(ElementInput... elements) {
        violations.clear();
        return FacilityMapLayout.place(List.of(elements), 40, 20, REFERENCES, violations);
    }

    private List<String> codes() {
        return violations.stream().map(violation -> violation.field() + " " + violation.code()).toList();
    }

    @Test
    void bedRoomComesFromItsPositionNotFromTheClient() {
        List<PlacedElement> placed = place(room(ROOM, WARD, " 101 ", 0), bed(BED, 4));

        assertThat(violations).isEmpty();
        assertThat(placed.get(0).label()).isEqualTo("101");
        assertThat(placed.get(1)).satisfies(bed -> {
            assertThat(bed.roomId()).isEqualTo(ROOM);
            assertThat(bed.wardId()).isEqualTo(WARD);
            assertThat(bed.label()).isNull();
            assertThat(bed.category()).isNull();
            assertThat(bed.color()).isNull();
            assertThat(bed.shape()).as("beds are always rectangles").isEqualTo(Shape.RECTANGLE);
        });
    }

    @Test
    void mappedBedMustStandInsideARoomOfItsOwnWard() {
        place(room(ROOM, WARD, "101", 0), bed(BED, 20));
        assertThat(codes()).containsExactly("elements[1].bedId NotInRoom");

        place(room(ROOM, OTHER_WARD, "101", 0), bed(BED, 4));
        assertThat(codes()).containsExactly("elements[1].bedId WrongWard");
    }

    @Test
    void polygonRoomsAreIrregularAndContainTheirBeds() {
        // L biçimli oda: yatak kolun içinde, ikincisi oyuğun içinde (oda dışında).
        List<Point> shape = points(0, 0, 12, 0, 12, 6, 6, 6, 6, 18, 0, 18);
        List<PlacedElement> placed = place(polygonRoom(ROOM, WARD, "L-1", shape), bed(BED, 1, 10, 450));

        assertThat(violations).isEmpty();
        PlacedElement room = placed.get(0);
        assertThat(room.shape()).isEqualTo(Shape.POLYGON);
        assertThat(room.points()).hasSize(6);
        assertThat(List.of(room.x(), room.y(), room.width(), room.height())).as("bounding box").containsExactly(0, 0, 12, 18);
        assertThat(placed.get(1).roomId()).isEqualTo(ROOM);
        assertThat(placed.get(1).rotation()).as("rotation is normalised").isEqualTo(90);

        place(polygonRoom(ROOM, WARD, "L-1", shape), bed(BED, 8, 10, 0));
        assertThat(codes()).containsExactly("elements[1].bedId NotInRoom");
    }

    @Test
    void invalidPolygonsAreRejected() {
        place(polygonRoom(null, WARD, "A", points(0, 0, 10, 0)),
            polygonRoom(null, WARD, "B", points(0, 0, 10, 10, 10, 0, 0, 6)),
            polygonRoom(null, WARD, "C", points(0, 0, 50, 0, 50, 5)),
            polygonRoom(null, WARD, "D", points(0, 0, 10, 0, 20, 0)),
            polygonRoom(null, WARD, "E", null));

        assertThat(codes()).containsExactly("elements[0].points Size", "elements[1].points SelfIntersecting",
            "elements[2].points OutOfBounds", "elements[3].points Area", "elements[4].points Size");
    }

    @Test
    void zonesAreLogicalAreasWithACategoryAndAnOptionalLink() {
        List<PlacedElement> placed = place(zone("WARD", null, WARD, null), zone("department", "Cardiology", null, DEPARTMENT),
            zone("RESTRICTED", "Pharmacy store", null, null), space("CORRIDOR", null), room(ROOM, WARD, "101", 25), bed(BED, 27));

        assertThat(violations).isEmpty();
        assertThat(placed.get(0).wardId()).isEqualTo(WARD);
        assertThat(placed.get(1).category()).isEqualTo("DEPARTMENT");
        assertThat(placed.get(1).departmentId()).isEqualTo(DEPARTMENT);
        assertThat(placed.get(2).wardId()).isNull();
        assertThat(placed.get(3).category()).isEqualTo("CORRIDOR");
        assertThat(placed.get(5).roomId()).as("zones never claim a bed; rooms do").isEqualTo(ROOM);
    }

    @Test
    void invalidZonesAndSpacesAreReported() {
        place(zone("WARD", null, null, null), zone("DEPARTMENT", null, null, UUID.randomUUID()), zone("PARKING", "Car park", null, null),
            zone("OTHER", null, null, null), zone("OTHER", "Both", WARD, DEPARTMENT), space(null, "Hall"), space("WARD", "Hall"),
            new ElementInput(null, ElementType.ZONE, Shape.POLYGON, "Tinted", "OTHER", "teal", null, null, null, null, null, null, null,
                points(0, 0, 5, 0, 5, 5), null));

        assertThat(codes()).containsExactly("elements[0].wardId NotNull", "elements[1].departmentId NotFound",
            "elements[2].category OneOf", "elements[3].label NotBlank", "elements[4].departmentId Conflict", "elements[5].category NotNull",
            "elements[6].category OneOf", "elements[7].color Pattern");
    }

    @Test
    void invalidElementsAreReportedTogether() {
        place(new ElementInput(null, null, null, null, null, null, null, null, null, 0, 0, 1, 1, null, null),
            new ElementInput(null, ElementType.SPACE, null, "Corridor", "CORRIDOR", null, null, null, null, 35, 0, 10, 2, null, null),
            room(null, WARD, "101", 0), room(null, WARD, "101", 12), room(null, UUID.randomUUID(), null, 24),
            bed(BED, 1), bed(BED, 5), bed(FAR_BED, 9), bed(UUID.randomUUID(), 9));

        assertThat(codes()).containsExactly(
            "elements[0].type NotNull", "elements[1] OutOfBounds", "elements[3].label Unique",
            "elements[4].wardId NotFound", "elements[4].label NotBlank", "elements[6].bedId Unique", "elements[7].bedId Conflict",
            "elements[8].bedId NotFound");
    }
}
