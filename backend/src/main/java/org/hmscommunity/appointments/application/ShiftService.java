package org.hmscommunity.appointments.application;

import java.math.BigDecimal;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import org.hmscommunity.appointments.application.ShiftRepository.PhysicianShift;
import org.hmscommunity.appointments.domain.ShiftType;
import org.hmscommunity.appointments.domain.TimeSlot;
import org.hmscommunity.common.HospitalTime;
import org.hmscommunity.common.web.ApiException;
import org.hmscommunity.common.web.ConcurrentUpdateException;
import org.hmscommunity.common.web.FieldViolation;
import org.hmscommunity.common.web.RequestValidationException;
import org.hmscommunity.security.AuthenticatedStaff;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * US-25 (#320): hekim vardiya ve nöbetleri. Bir vardiya tek kayıttır; gece yarısını ve birden fazla günü kapsayabilir
 * (24 saat sınırı yoktur) ve günlere bölünmez. Bitiş yerine saat cinsinden süre verilebilir; kaydetmeden önce bitişe
 * çevrilir. Aynı hekimin vardiyaları çakışamaz, art arda gelebilir. Haftalık çalışma saatleri (US-10) ayrıca yönetilir.
 */
@Service
@Transactional
public class ShiftService {

    static final int MAX_NOTE = 500;
    /** Teknik üst sınır (bir artık yıl); PO süre sınırı koymadı. */
    static final BigDecimal MAX_DURATION_HOURS = BigDecimal.valueOf(8784);
    static final int MAX_WINDOW_DAYS = 366;
    static final int DEFAULT_WINDOW_DAYS = 31;
    private static final BigDecimal QUARTER = new BigDecimal("0.25");

    private final ShiftRepository shifts;
    private final HospitalTime hospitalTime;
    private final Clock clock;

    public ShiftService(ShiftRepository shifts, HospitalTime hospitalTime, Clock clock) {
        this.shifts = shifts;
        this.hospitalTime = hospitalTime;
        this.clock = clock;
    }

    /** Vardiya isteği; {@code endsAt} ile {@code durationHours}'tan tam olarak biri verilir. */
    public record ShiftInput(UUID physicianId, ShiftType shiftType, Instant startsAt, Instant endsAt,
            BigDecimal durationHours, String note, Long version) {
    }

    /** Hastane günleriyle {@code [from, to]} (dahil) aralığıyla kesişen vardiyalar; varsayılan bugünden 31 gün. */
    @Transactional(readOnly = true)
    public List<PhysicianShift> list(UUID physicianId, LocalDate from, LocalDate to) {
        ZoneId zone = hospitalTime.zone();
        LocalDate first = from != null ? from : clock.instant().atZone(zone).toLocalDate();
        LocalDate last = to != null ? to : first.plusDays(DEFAULT_WINDOW_DAYS - 1);
        if (last.isBefore(first) || first.plusDays(MAX_WINDOW_DAYS).isBefore(last)) {
            throw new RequestValidationException(List.of(new FieldViolation("to", "Range",
                "must not be before from and at most " + MAX_WINDOW_DAYS + " days after it")));
        }
        return shifts.find(physicianId, first.atStartOfDay(zone).toInstant(), last.plusDays(1).atStartOfDay(zone).toInstant());
    }

    public PhysicianShift create(ShiftInput input, AuthenticatedStaff actor) {
        PhysicianShift shift = validated(null, input);
        UUID id = shifts.insert(shift, actor);
        return shifts.findById(id).orElseThrow(ShiftService::notFound);
    }

    public PhysicianShift update(UUID shiftId, ShiftInput input, AuthenticatedStaff actor) {
        shifts.findById(shiftId).orElseThrow(ShiftService::notFound);
        if (input.version() == null) {
            throw new RequestValidationException(List.of(new FieldViolation("version", "NotNull", "must not be null")));
        }
        PhysicianShift shift = validated(shiftId, input);
        if (!shifts.update(shift, input.version(), actor)) {
            throw new ConcurrentUpdateException();
        }
        return shifts.findById(shiftId).orElseThrow(ShiftService::notFound);
    }

    /** O aralıkta önceden verilmiş randevular silinmez (V20). */
    public void delete(UUID shiftId, AuthenticatedStaff actor) {
        shifts.findById(shiftId).orElseThrow(ShiftService::notFound);
        shifts.delete(shiftId, actor);
    }

    private PhysicianShift validated(UUID shiftId, ShiftInput input) {
        List<FieldViolation> violations = new ArrayList<>();
        if (input.physicianId() == null) {
            violations.add(new FieldViolation("physicianId", "NotNull", "must not be null"));
        }
        if (input.shiftType() == null) {
            violations.add(new FieldViolation("shiftType", "NotNull", "must not be null"));
        }
        Instant start = input.startsAt();
        if (start == null) {
            violations.add(new FieldViolation("startsAt", "NotNull", "must not be null"));
        } else if (!TimeSlot.isAligned(start)) {
            violations.add(new FieldViolation("startsAt", "SlotAlignment", "must be on a quarter of an hour"));
        }
        Instant end = end(start, input, violations);
        String note = note(input.note(), violations);
        if (!violations.isEmpty()) {
            throw new RequestValidationException(violations);
        }
        Boolean physician = shifts.isPhysicianCategory(input.physicianId()).orElseThrow(ClinicianNotFoundException::new);
        if (!physician) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "SHIFT_STAFF_NOT_PHYSICIAN", "Not a physician",
                "Shifts and on-call duty can only be assigned to Physician or Doctor staff.");
        }
        if (shifts.overlaps(input.physicianId(), start, end, shiftId)) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "SHIFT_OVERLAP", "Shift overlap",
                "A physician's shifts must not overlap.");
        }
        return new PhysicianShift(shiftId, input.physicianId(), null, input.shiftType(), start, end, null, note, 0);
    }

    private static Instant end(Instant start, ShiftInput input, List<FieldViolation> violations) {
        if (input.endsAt() != null && input.durationHours() != null) {
            violations.add(new FieldViolation("durationHours", "OnlyOne", "give either endsAt or durationHours, not both"));
            return null;
        }
        if (input.endsAt() == null && input.durationHours() == null) {
            violations.add(new FieldViolation("endsAt", "NotNull", "endsAt or durationHours is required"));
            return null;
        }
        if (input.durationHours() != null) {
            BigDecimal hours = input.durationHours();
            if (hours.signum() <= 0 || hours.compareTo(MAX_DURATION_HOURS) > 0
                    || hours.remainder(QUARTER).signum() != 0) {
                violations.add(new FieldViolation("durationHours", "Range",
                    "must be a positive multiple of 0.25 hours up to " + MAX_DURATION_HOURS));
                return null;
            }
            return start == null ? null : start.plus(Duration.ofMinutes(hours.multiply(BigDecimal.valueOf(60)).longValueExact()));
        }
        Instant end = input.endsAt();
        if (!TimeSlot.isAligned(end)) {
            violations.add(new FieldViolation("endsAt", "SlotAlignment", "must be on a quarter of an hour"));
        } else if (start != null && !end.isAfter(start)) {
            violations.add(new FieldViolation("endsAt", "END_BEFORE_START", "must be after startsAt"));
        } else if (start != null && Duration.between(start, end).toHours() > MAX_DURATION_HOURS.longValue()) {
            violations.add(new FieldViolation("endsAt", "Range", "must be at most " + MAX_DURATION_HOURS + " hours after startsAt"));
        }
        return end;
    }

    private static String note(String value, List<FieldViolation> violations) {
        if (value == null || value.isBlank()) {
            return null;
        }
        String note = value.strip();
        if (note.length() > MAX_NOTE) {
            violations.add(new FieldViolation("note", "Size", "size must be at most " + MAX_NOTE));
        }
        if (note.chars().anyMatch(c -> Character.isISOControl(c) && c != '\n' && c != '\r' && c != '\t')) {
            violations.add(new FieldViolation("note", "Pattern", "must not contain control characters"));
        }
        return note;
    }

    private static ApiException notFound() {
        return new ApiException(HttpStatus.NOT_FOUND, "SHIFT_NOT_FOUND", "Shift not found", "No shift exists with this id.");
    }
}
