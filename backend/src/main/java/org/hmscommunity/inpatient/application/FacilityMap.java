package org.hmscommunity.inpatient.application;

import com.fasterxml.jackson.annotation.JsonInclude;
import java.time.Instant;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import org.hmscommunity.inpatient.domain.BedStatus;

/**
 * OpenAPI {@code FacilityMap}: bir katın haritası. Yatak durumu burada saklanmaz; her okumada
 * {@code hospital_beds.status} değerinden gelir, böylece yatış, taburcu ve temizlik haritaya hemen yansır.
 */
public record FacilityMap(Floor floor, List<Element> elements) {

    /** OpenAPI {@code Building}. Binalar yöneticinin verdiği sırayla listelenir. */
    public record Building(UUID id, String name, int sortOrder, int floorCount, long version) {
    }

    /** OpenAPI {@code Floor}. Izgara birimi çizimden bağımsızdır; {@code building} binanın adıdır. */
    public record Floor(UUID id, UUID buildingId, String building, String name, int level, int gridWidth, int gridHeight,
            int elementCount, long version, Instant updatedAt) {
    }

    /**
     * ZONE mantıksal bölgedir (servis, bölüm, bekleme alanı…), ROOM fiziksel hasta odasıdır, SPACE servise ait olmayan
     * fiziksel alandır (koridor, depo, merdiven…), BED veritabanındaki bir yataktır.
     */
    public enum ElementType {
        ZONE, ROOM, SPACE, BED
    }

    public enum Shape {
        RECTANGLE, ELLIPSE, POLYGON
    }

    public static final Set<String> ZONE_CATEGORIES =
        Set.of("WARD", "DEPARTMENT", "CORRIDOR", "WAITING", "STORAGE", "RESTRICTED", "CLINICAL", "OTHER");
    public static final Set<String> SPACE_CATEGORIES =
        Set.of("CORRIDOR", "WAITING", "STORAGE", "UTILITY", "STAIRS", "ELEVATOR", "OFFICE", "RESTROOM", "OTHER");

    /** Çokgen köşesi, ızgara biriminde (en çok iki ondalık). */
    public record Point(double x, double y) {
    }

    /**
     * @param label görünen ad: verilmemişse servisin veya bölümün adı, odada numara, yatakta etiket
     * @param points yalnızca çokgende; {@code x, y, width, height} her zaman sınırlayıcı kutudur
     * @param bed yalnızca yatakta
     * @param beds yalnızca odada: odadaki yatak sayıları
     */
    @JsonInclude(JsonInclude.Include.NON_NULL)
    public record Element(UUID id, ElementType type, Shape shape, String label, String category, String color, UUID wardId,
            String wardName, UUID departmentId, String departmentName, UUID roomId, UUID bedId, int x, int y, int width, int height,
            List<Point> points, int rotation, BedState bed, BedCounts beds) {
    }

    /** @param status yalnızca temizlik yetkisi olan personel için, temizlik beklemeyen yatakta {@code null} */
    @JsonInclude(JsonInclude.Include.NON_NULL)
    public record BedState(BedStatus status, String statusReason, Instant statusChangedAt) {
    }

    /** Kaydedilen harita öğesi (OpenAPI {@code FacilityMapElementInput}); sıra çizim sırasıdır. */
    public record ElementInput(UUID id, ElementType type, Shape shape, String label, String category, String color, UUID wardId,
            UUID departmentId, UUID bedId, Integer x, Integer y, Integer width, Integer height, List<Point> points, Integer rotation) {
    }

    /** OpenAPI {@code FacilityMapChanges}: katın tüm yerleşimi tek işlemde değişir. */
    public record Changes(Long version, Integer gridWidth, Integer gridHeight, List<ElementInput> elements) {
    }

    /** OpenAPI {@code BedDetails}. {@code admission} yalnızca yatışları görebilen personele döner. */
    @JsonInclude(JsonInclude.Include.NON_NULL)
    public record BedDetails(UUID id, String label, UUID wardId, String wardName, String department, UUID roomId, String roomNumber,
            String floorName, String building, BedStatus status, String statusReason, Instant statusChangedAt, Instant lastCleanedAt,
            Instant lastMaintenanceAt, long version, boolean admissionVisible, BedAdmission admission) {
    }

    public record BedAdmission(UUID id, UUID patientId, String patientName, Instant admittedAt) {
    }
}
