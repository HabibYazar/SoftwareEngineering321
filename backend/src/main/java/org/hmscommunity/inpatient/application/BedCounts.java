package org.hmscommunity.inpatient.application;

import org.hmscommunity.inpatient.domain.BedStatus;

/**
 * Bir kapsamdaki (hastane, servis, bölüm, kat, oda) yatak sayıları ve doluluk oranı. Oran, bakımdakiler dahil tüm
 * yataklar içinde dolu olanların yüzdesidir; yatağı olmayan kapsamda {@code null}'dır.
 */
public record BedCounts(int total, int available, int occupied, int cleaning, int outOfService, Double occupancyRate) {

    public static final BedCounts EMPTY = new BedCounts(0, 0, 0, 0, 0, null);

    public BedCounts plus(BedStatus status, int count) {
        return of(available + (status == BedStatus.AVAILABLE ? count : 0), occupied + (status == BedStatus.OCCUPIED ? count : 0),
            cleaning + (status == BedStatus.CLEANING ? count : 0), outOfService + (status == BedStatus.OUT_OF_SERVICE ? count : 0));
    }

    private static BedCounts of(int available, int occupied, int cleaning, int outOfService) {
        int total = available + occupied + cleaning + outOfService;
        return new BedCounts(total, available, occupied, cleaning, outOfService, percentage(occupied, total));
    }

    /** Bir ondalık basamaklı yüzde. */
    public static Double percentage(int part, int total) {
        return total == 0 ? null : Math.round(1000.0 * part / total) / 10.0;
    }
}
