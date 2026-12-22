package org.hmscommunity.appointments.domain;

/** Randevu ekranındaki bir slotun durumu (OpenAPI {@code DaySlot.status}). */
public enum SlotStatus {
    /** Seçilebilir. */
    AVAILABLE,
    /** İptal edilmemiş bir randevu var. */
    BOOKED,
    /** Geçmiş saat veya hekimin çalışma saatleri dışında (ör. öğle arası). */
    UNAVAILABLE
}
