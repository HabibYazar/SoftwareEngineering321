package org.hmscommunity.inpatient.application;

import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

/**
 * OpenAPI {@code BedCapacity}: yatak kapasitesi ve servis doluluğu ekranlarının ortak verisi. Şu anki sayılar
 * {@code hospital_beds.status} değerinden, geçmiş günler yatış kayıtlarından hesaplanır. Hasta bilgisi içermez.
 */
public record BedCapacity(LocalDate from, LocalDate to, Instant generatedAt, BedCounts totals, List<WardCapacity> wards,
        List<DepartmentCapacity> departments, List<FloorCapacity> floors, List<RoomCapacity> rooms, List<DayCapacity> trend,
        List<CapacityAlert> alerts) {

    /** @param floors haritada servisin yer aldığı katlar */
    public record WardCapacity(UUID id, String name, UUID departmentId, String department, List<UUID> floors, BedCounts beds) {
    }

    /** @param id bölümü belirlenmemiş servisler için {@code null} */
    public record DepartmentCapacity(UUID id, String name, BedCounts beds) {
    }

    /** @param id haritaya yerleştirilmemiş yataklar için {@code null} */
    public record FloorCapacity(UUID id, String building, String name, Integer level, BedCounts beds) {
    }

    public record RoomCapacity(UUID id, String number, UUID wardId, UUID floorId, BedCounts beds) {
    }

    /**
     * Gün sonu (bugün için şu anki) yatan hasta sayısı ve o gün var olan yatak sayısı.
     *
     * @param admissions o gün yapılan yatışlar
     * @param wards aynı günün servis kırılımı
     */
    public record DayCapacity(LocalDate date, int occupied, int beds, Double occupancyRate, int admissions, int discharges,
            List<WardDay> wards) {
    }

    public record WardDay(UUID wardId, int occupied, int beds) {
    }

    /**
     * @param code {@code WARD_FULL}, {@code WARD_NEARLY_FULL}, {@code CLEANING_DELAYED}, {@code BEDS_OUT_OF_SERVICE}
     * @param count kodun sayısı: boş yatak, bekleyen veya kullanım dışı yatak
     */
    public record CapacityAlert(String code, Severity severity, UUID wardId, String wardName, int count) {
    }

    public enum Severity {
        CRITICAL, WARNING, INFO
    }
}
