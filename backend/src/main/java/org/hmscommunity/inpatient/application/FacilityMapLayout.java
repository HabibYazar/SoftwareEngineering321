package org.hmscommunity.inpatient.application;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.hmscommunity.common.web.FieldViolation;
import org.hmscommunity.inpatient.application.FacilityMap.ElementInput;
import org.hmscommunity.inpatient.application.FacilityMap.ElementType;
import org.hmscommunity.inpatient.application.FacilityMap.Point;
import org.hmscommunity.inpatient.application.FacilityMap.Shape;
import org.hmscommunity.inpatient.application.MapGeometry.Box;

/**
 * Harita yerleşiminin saf (yan etkisiz) kuralları: sınırlar, çokgen geometrisi, zorunlu alanlar, bölge kategorileri,
 * tekil yatak ve oda numarası, yatağın hangi odada olduğu. Oda bağı istemciden alınmaz, yatağın merkezinden hesaplanır;
 * haritadaki her yatak kendi servisinin bir odasının içinde olmalıdır.
 */
public final class FacilityMapLayout {

    static final int MIN_GRID_WIDTH = 20;
    static final int MAX_GRID_WIDTH = 200;
    static final int MIN_GRID_HEIGHT = 12;
    static final int MAX_GRID_HEIGHT = 150;
    static final int MAX_ELEMENTS = 1000;
    static final int MAX_LABEL = 80;
    static final int MAX_ROOM_NUMBER = 40;
    static final int MIN_POINTS = 3;
    static final int MAX_POINTS = 200;
    /** En küçük çokgen alanı (ızgara birimi kare). */
    static final double MIN_AREA = 0.5;

    private FacilityMapLayout() {
    }

    /**
     * Doğrulanmış öğe.
     *
     * @param id her zaman dolu; odada oda kimliğidir
     * @param roomId odada kendisi, yatakta içinde bulunduğu oda
     * @param points yalnızca çokgende
     */
    public record PlacedElement(UUID id, ElementType type, Shape shape, String label, String category, String color, UUID wardId,
            UUID departmentId, UUID bedId, UUID roomId, int x, int y, int width, int height, List<Point> points, int rotation,
            int zIndex) {

        private Box box() {
            return new Box(x, y, width, height);
        }

        private boolean containsCenterOf(PlacedElement other) {
            return MapGeometry.contains(shape, box(), points, other.x + other.width / 2.0, other.y + other.height / 2.0);
        }

        private PlacedElement inRoom(UUID room) {
            return new PlacedElement(id, type, shape, label, category, color, wardId, departmentId, bedId, room, x, y, width, height,
                points, rotation, zIndex);
        }
    }

    /** Öğelerin göndergelerinin veritabanındaki karşılıkları. */
    record References(Set<UUID> wards, Set<UUID> departments, Map<UUID, UUID> wardOfBed, Set<UUID> bedsElsewhere, Set<UUID> roomsElsewhere) {
    }

    private record Geometry(Shape shape, Box box, List<Point> points) {
    }

    /** Hataları {@code violations} listesine ekler; hata yoksa kaydedilecek öğeleri döndürür. */
    static List<PlacedElement> place(List<ElementInput> elements, int gridWidth, int gridHeight, References references,
            List<FieldViolation> violations) {
        List<PlacedElement> placed = new ArrayList<>();
        Set<UUID> ids = new HashSet<>();
        Set<UUID> beds = new HashSet<>();
        Set<String> roomNumbers = new HashSet<>();
        for (int index = 0; index < elements.size(); index++) {
            ElementInput element = elements.get(index);
            String path = "elements[" + index + "]";
            if (element == null || element.type() == null) {
                violations.add(new FieldViolation(path + ".type", "NotNull", "must not be null"));
                continue;
            }
            Geometry geometry = geometry(element, gridWidth, gridHeight, path, violations);
            if (geometry == null) {
                continue;
            }
            UUID id = element.id() == null ? UUID.randomUUID() : element.id();
            if (!ids.add(id)) {
                violations.add(new FieldViolation(path + ".id", "Unique", "must be unique"));
            }
            String label = label(element, path, violations);
            String category = null;
            String color = color(element, path, violations);
            UUID wardId = null;
            UUID departmentId = null;
            UUID bedId = null;
            int rotation = 0;
            switch (element.type()) {
                case ZONE -> {
                    category = category(element.category(), FacilityMap.ZONE_CATEGORIES, path, violations);
                    if (element.wardId() != null && element.departmentId() != null) {
                        violations.add(new FieldViolation(path + ".departmentId", "Conflict", "a zone links a ward or a department, not both"));
                    }
                    if ("WARD".equals(category) || element.wardId() != null) {
                        wardId = required(element.wardId(), references.wards(), path + ".wardId", violations);
                    }
                    if ("DEPARTMENT".equals(category) || element.departmentId() != null) {
                        departmentId = required(element.departmentId(), references.departments(), path + ".departmentId", violations);
                    }
                    if (label == null && wardId == null && departmentId == null && !"WARD".equals(category) && !"DEPARTMENT".equals(category)) {
                        violations.add(new FieldViolation(path + ".label", "NotBlank", "a zone needs a name or a linked ward or department"));
                    }
                }
                case SPACE -> category = category(element.category(), FacilityMap.SPACE_CATEGORIES, path, violations);
                case ROOM -> {
                    wardId = required(element.wardId(), references.wards(), path + ".wardId", violations);
                    if (label == null) {
                        violations.add(new FieldViolation(path + ".label", "NotBlank", "a room needs a number"));
                    } else if (!roomNumbers.add(label.toLowerCase(Locale.ROOT))) {
                        violations.add(new FieldViolation(path + ".label", "Unique", "is already used by another room on this floor"));
                    }
                    if (references.roomsElsewhere().contains(id)) {
                        violations.add(new FieldViolation(path + ".id", "Conflict", "belongs to another floor"));
                    }
                }
                case BED -> {
                    label = null;
                    color = null;
                    bedId = element.bedId();
                    rotation = Math.floorMod(element.rotation() == null ? 0 : element.rotation(), 360);
                    wardId = references.wardOfBed().get(bedId);
                    if (wardId == null) {
                        violations.add(new FieldViolation(path + ".bedId", "NotFound", "must be an existing bed"));
                    } else if (!beds.add(bedId)) {
                        violations.add(new FieldViolation(path + ".bedId", "Unique", "is already on this map"));
                    } else if (references.bedsElsewhere().contains(bedId)) {
                        violations.add(new FieldViolation(path + ".bedId", "Conflict", "is already placed on another floor"));
                    }
                }
                default -> throw new IllegalStateException("Unknown element type " + element.type());
            }
            Box box = geometry.box();
            placed.add(new PlacedElement(id, element.type(), geometry.shape(), label, category, color, wardId, departmentId, bedId,
                element.type() == ElementType.ROOM ? id : null, box.x(), box.y(), box.width(), box.height(), geometry.points(), rotation,
                index));
        }
        return violations.isEmpty() ? withRooms(placed, violations) : List.of();
    }

    private static List<PlacedElement> withRooms(List<PlacedElement> placed, List<FieldViolation> violations) {
        List<PlacedElement> rooms = placed.stream().filter(element -> element.type() == ElementType.ROOM).toList();
        return placed.stream().map(element -> {
            if (element.type() != ElementType.BED) {
                return element;
            }
            // Üst üste çizilmiş odalarda en üstteki geçerlidir.
            PlacedElement room = rooms.stream().filter(candidate -> candidate.containsCenterOf(element))
                .reduce((lower, upper) -> upper).orElse(null);
            String field = "elements[" + element.zIndex() + "].bedId";
            if (room == null) {
                violations.add(new FieldViolation(field, "NotInRoom", "must be placed inside a room"));
            } else if (!room.wardId().equals(element.wardId())) {
                violations.add(new FieldViolation(field, "WrongWard", "must be placed in a room of its own ward"));
            }
            return element.inRoom(room == null ? null : room.id());
        }).toList();
    }

    private static Geometry geometry(ElementInput element, int gridWidth, int gridHeight, String path, List<FieldViolation> violations) {
        Shape shape = element.shape() == null || element.type() == ElementType.BED ? Shape.RECTANGLE : element.shape();
        if (shape == Shape.POLYGON) {
            List<Point> points = element.points();
            if (points == null || points.size() < MIN_POINTS || points.size() > MAX_POINTS) {
                violations.add(new FieldViolation(path + ".points", "Size", "a polygon needs between " + MIN_POINTS + " and " + MAX_POINTS
                    + " points"));
                return null;
            }
            List<Point> rounded = new ArrayList<>();
            for (Point point : points) {
                if (point == null || !Double.isFinite(point.x()) || !Double.isFinite(point.y()) || point.x() < 0 || point.y() < 0
                    || point.x() > gridWidth || point.y() > gridHeight) {
                    violations.add(new FieldViolation(path + ".points", "OutOfBounds", "every point must be inside the floor grid"));
                    return null;
                }
                rounded.add(new Point(Math.round(point.x() * 100) / 100.0, Math.round(point.y() * 100) / 100.0));
            }
            if (MapGeometry.area(rounded) < MIN_AREA) {
                violations.add(new FieldViolation(path + ".points", "Area", "the polygon is too small"));
                return null;
            }
            if (!MapGeometry.simple(rounded)) {
                violations.add(new FieldViolation(path + ".points", "SelfIntersecting", "the boundary must not cross itself"));
                return null;
            }
            return new Geometry(shape, MapGeometry.bounds(rounded), List.copyOf(rounded));
        }
        if (!insideGrid(element, gridWidth, gridHeight)) {
            violations.add(new FieldViolation(path, "OutOfBounds", "must be at least one grid unit and inside the floor grid"));
            return null;
        }
        return new Geometry(shape, new Box(element.x(), element.y(), element.width(), element.height()), null);
    }

    private static boolean insideGrid(ElementInput element, int gridWidth, int gridHeight) {
        return element.x() != null && element.y() != null && element.width() != null && element.height() != null
            && element.x() >= 0 && element.y() >= 0 && element.width() >= 1 && element.height() >= 1
            && element.width() <= gridWidth && element.height() <= gridHeight
            && element.x() <= gridWidth - element.width() && element.y() <= gridHeight - element.height();
    }

    private static String label(ElementInput element, String path, List<FieldViolation> violations) {
        String text = element.label() == null ? "" : element.label().strip().replaceAll("\\s+", " ");
        int limit = element.type() == ElementType.ROOM ? MAX_ROOM_NUMBER : MAX_LABEL;
        if (text.length() > limit) {
            violations.add(new FieldViolation(path + ".label", "Size", "size must be between 1 and " + limit));
        }
        if (text.chars().anyMatch(Character::isISOControl)) {
            violations.add(new FieldViolation(path + ".label", "Pattern", "must not contain control characters"));
        }
        return text.isEmpty() ? null : text;
    }

    private static String category(String value, Set<String> allowed, String path, List<FieldViolation> violations) {
        if (value == null || value.isBlank()) {
            violations.add(new FieldViolation(path + ".category", "NotNull", "must not be null"));
            return null;
        }
        String category = value.strip().toUpperCase(Locale.ROOT);
        if (!allowed.contains(category)) {
            violations.add(new FieldViolation(path + ".category", "OneOf", "must be one of " + allowed.stream().sorted().toList()));
            return null;
        }
        return category;
    }

    private static String color(ElementInput element, String path, List<FieldViolation> violations) {
        if (element.color() == null || element.color().isBlank()) {
            return null;
        }
        String color = element.color().strip().toLowerCase(Locale.ROOT);
        if (!color.matches("^#[0-9a-f]{6}$")) {
            violations.add(new FieldViolation(path + ".color", "Pattern", "must be a colour such as #1f7a8c"));
            return null;
        }
        return color;
    }

    private static UUID required(UUID id, Set<UUID> known, String field, List<FieldViolation> violations) {
        if (id == null) {
            violations.add(new FieldViolation(field, "NotNull", "must not be null"));
        } else if (!known.contains(id)) {
            violations.add(new FieldViolation(field, "NotFound", "does not exist"));
        }
        return id;
    }
}
