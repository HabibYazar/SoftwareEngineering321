package org.hmscommunity.inpatient.application;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
import org.hmscommunity.inpatient.application.FacilityMap.Point;
import org.hmscommunity.inpatient.application.FacilityMap.Shape;
import org.hmscommunity.inpatient.application.MapGeometry.Box;
import org.junit.jupiter.api.Test;

class MapGeometryTest {

    private static final List<Point> SQUARE = List.of(new Point(0, 0), new Point(4, 0), new Point(4, 4), new Point(0, 4));

    @Test
    void areaAndBoundsOfAPolygon() {
        List<Point> triangle = List.of(new Point(0.5, 0.5), new Point(6.25, 0.5), new Point(0.5, 3.75));
        assertThat(MapGeometry.area(SQUARE)).isEqualTo(16);
        assertThat(MapGeometry.bounds(triangle)).isEqualTo(new Box(0, 0, 7, 4));
    }

    @Test
    void simplePolygonsDoNotCrossThemselves() {
        assertThat(MapGeometry.simple(SQUARE)).isTrue();
        assertThat(MapGeometry.simple(List.of(new Point(0, 0), new Point(4, 4), new Point(4, 0), new Point(0, 4)))).isFalse();
        assertThat(MapGeometry.simple(List.of(new Point(0, 0), new Point(0, 0), new Point(4, 0), new Point(0, 4)))).as("repeated vertex")
            .isFalse();
    }

    @Test
    void containmentForEveryShape() {
        Box box = new Box(0, 0, 4, 4);
        assertThat(MapGeometry.contains(Shape.POLYGON, box, SQUARE, 2, 2)).isTrue();
        assertThat(MapGeometry.contains(Shape.POLYGON, box, SQUARE, 4, 2)).as("on the boundary").isTrue();
        assertThat(MapGeometry.contains(Shape.POLYGON, box, SQUARE, 5, 2)).isFalse();
        assertThat(MapGeometry.contains(Shape.ELLIPSE, box, null, 0.2, 0.2)).as("corner outside the ellipse").isFalse();
        assertThat(MapGeometry.contains(Shape.ELLIPSE, box, null, 2, 0.5)).isTrue();
        assertThat(MapGeometry.contains(Shape.RECTANGLE, box, null, 0.2, 0.2)).isTrue();
    }
}
