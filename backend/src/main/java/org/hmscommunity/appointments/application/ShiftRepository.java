package org.hmscommunity.appointments.application;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.hmscommunity.appointments.domain.ShiftType;
import org.hmscommunity.security.AuthenticatedStaff;

/**
 * US-25 (#320): hekim vardiyaları için port (V20 {@code physician_shifts}). Hekim kategorisi (HB012), bitiş >
 * başlangıç ve çakışma (HB011) kuralları veritabanında da uygulanır; her değişiklik önceki/sonraki değerleriyle loglanır.
 */
public interface ShiftRepository {

    /** Personel hekim kategorisinde mi; personel yoksa boş. */
    Optional<Boolean> isPhysicianCategory(UUID staffMemberId);

    boolean overlaps(UUID physicianId, Instant startsAt, Instant endsAt, UUID exceptShiftId);

    /** {@code [from, to)} ile kesişen vardiyalar, başlangıca göre sıralı; {@code physicianId} boşsa tüm hekimler. */
    List<PhysicianShift> find(UUID physicianId, Instant from, Instant to);

    Optional<PhysicianShift> findById(UUID shiftId);

    UUID insert(PhysicianShift shift, AuthenticatedStaff actor);

    /** İyimser kilitle günceller; sürüm eşleşmezse {@code false}. */
    boolean update(PhysicianShift shift, long version, AuthenticatedStaff actor);

    void delete(UUID shiftId, AuthenticatedStaff actor);

    /** @param durationHours veritabanında başlangıç ve bitişten hesaplanır (salt okunur) */
    record PhysicianShift(UUID id, UUID physicianId, String physicianName, ShiftType shiftType, Instant startsAt,
            Instant endsAt, BigDecimal durationHours, String note, long version) {
    }
}
