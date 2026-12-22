package org.hmscommunity.inpatient.application;

import java.util.List;
import org.hmscommunity.inpatient.application.FacilityMap.Point;
import org.hmscommunity.inpatient.application.FacilityMap.Shape;

/** Harita geometrisinin saf hesapları: çokgen alanı, basitlik (kendini kesmeme) ve bir noktanın şeklin içinde olması. */
public final class MapGeometry {

    private static final double EPSILON = 1e-9;

    private MapGeometry() {
    }

    /** Eksenlere hizalı kutu; çokgende köşelerin sınırlayıcı kutusu. */
    public record Box(int x, int y, int width, int height) {

        double centerX() {
            return x + width / 2.0;
        }

        double centerY() {
            return y + height / 2.0;
        }
    }

    /** İşaretli alanın mutlak değeri (shoelace). */
    public static double area(List<Point> points) {
        double sum = 0;
        for (int index = 0; index < points.size(); index++) {
            Point a = points.get(index);
            Point b = points.get((index + 1) % points.size());
            sum += a.x() * b.y() - b.x() * a.y();
        }
        return Math.abs(sum) / 2;
    }

    /** Ardışık olmayan iki kenar kesişmiyorsa ve tekrarlanan köşe yoksa çokgen basittir. */
    public static boolean simple(List<Point> points) {
        int count = points.size();
        for (int i = 0; i < count; i++) {
            Point a = points.get(i);
            Point b = points.get((i + 1) % count);
            if (same(a, b)) {
                return false;
            }
            for (int j = i + 1; j < count; j++) {
                boolean adjacent = j == i + 1 || (i == 0 && j == count - 1);
                if (adjacent) {
                    continue;
                }
                if (intersects(a, b, points.get(j), points.get((j + 1) % count))) {
                    return false;
                }
            }
        }
        return true;
    }

    public static Box bounds(List<Point> points) {
        double minX = points.stream().mapToDouble(Point::x).min().orElse(0);
        double minY = points.stream().mapToDouble(Point::y).min().orElse(0);
        double maxX = points.stream().mapToDouble(Point::x).max().orElse(0);
        double maxY = points.stream().mapToDouble(Point::y).max().orElse(0);
        int x = (int) Math.floor(minX + EPSILON);
        int y = (int) Math.floor(minY + EPSILON);
        return new Box(x, y, Math.max(1, (int) Math.ceil(maxX - EPSILON) - x), Math.max(1, (int) Math.ceil(maxY - EPSILON) - y));
    }

    /** Nokta şeklin içinde veya sınırında mı? Çokgende çift-tek kuralı. */
    public static boolean contains(Shape shape, Box box, List<Point> points, double px, double py) {
        if (shape == Shape.POLYGON && points != null) {
            if (onBoundary(points, px, py)) {
                return true;
            }
            boolean inside = false;
            for (int i = 0, j = points.size() - 1; i < points.size(); j = i++) {
                Point a = points.get(i);
                Point b = points.get(j);
                if ((a.y() > py) != (b.y() > py) && px < (b.x() - a.x()) * (py - a.y()) / (b.y() - a.y()) + a.x()) {
                    inside = !inside;
                }
            }
            return inside;
        }
        if (shape == Shape.ELLIPSE) {
            double rx = box.width() / 2.0;
            double ry = box.height() / 2.0;
            double dx = (px - box.centerX()) / rx;
            double dy = (py - box.centerY()) / ry;
            return dx * dx + dy * dy <= 1 + EPSILON;
        }
        return px >= box.x() && px <= box.x() + box.width() && py >= box.y() && py <= box.y() + box.height();
    }

    private static boolean onBoundary(List<Point> points, double px, double py) {
        Point p = new Point(px, py);
        for (int i = 0; i < points.size(); i++) {
            Point a = points.get(i);
            Point b = points.get((i + 1) % points.size());
            if (Math.abs(cross(a, b, p)) < EPSILON && within(a, b, p)) {
                return true;
            }
        }
        return false;
    }

    private static boolean same(Point a, Point b) {
        return Math.abs(a.x() - b.x()) < EPSILON && Math.abs(a.y() - b.y()) < EPSILON;
    }

    private static double cross(Point a, Point b, Point c) {
        return (b.x() - a.x()) * (c.y() - a.y()) - (b.y() - a.y()) * (c.x() - a.x());
    }

    private static boolean within(Point a, Point b, Point c) {
        return Math.min(a.x(), b.x()) - EPSILON <= c.x() && c.x() <= Math.max(a.x(), b.x()) + EPSILON
            && Math.min(a.y(), b.y()) - EPSILON <= c.y() && c.y() <= Math.max(a.y(), b.y()) + EPSILON;
    }

    private static boolean intersects(Point a, Point b, Point c, Point d) {
        double d1 = cross(c, d, a);
        double d2 = cross(c, d, b);
        double d3 = cross(a, b, c);
        double d4 = cross(a, b, d);
        if (((d1 > EPSILON && d2 < -EPSILON) || (d1 < -EPSILON && d2 > EPSILON))
            && ((d3 > EPSILON && d4 < -EPSILON) || (d3 < -EPSILON && d4 > EPSILON))) {
            return true;
        }
        return Math.abs(d1) < EPSILON && within(c, d, a) || Math.abs(d2) < EPSILON && within(c, d, b)
            || Math.abs(d3) < EPSILON && within(a, b, c) || Math.abs(d4) < EPSILON && within(a, b, d);
    }
}
