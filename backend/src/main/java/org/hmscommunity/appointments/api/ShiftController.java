package org.hmscommunity.appointments.api;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.util.List;
import java.util.UUID;
import org.hmscommunity.appointments.application.ShiftRepository.PhysicianShift;
import org.hmscommunity.appointments.application.ShiftService;
import org.hmscommunity.appointments.application.ShiftService.ShiftInput;
import org.hmscommunity.appointments.domain.ShiftType;
import org.hmscommunity.common.HospitalTime;
import org.hmscommunity.security.AuthenticatedStaff;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/** US-25 (#320): hekim vardiya ve nöbetleri. Erişim, çalışma saatleri gibi {@code DEPARTMENT_MANAGE} iznine bağlıdır. */
@RestController
class ShiftController {

    private final ShiftService shifts;
    private final HospitalTime hospitalTime;

    ShiftController(ShiftService shifts, HospitalTime hospitalTime) {
        this.shifts = shifts;
        this.hospitalTime = hospitalTime;
    }

    @GetMapping("/api/v1/shifts")
    List<ShiftResponse> list(@RequestParam(required = false) UUID physicianId,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to) {
        ZoneId zone = hospitalTime.zone();
        return shifts.list(physicianId, from, to).stream().map(shift -> ShiftResponse.from(shift, zone)).toList();
    }

    @PostMapping("/api/v1/shifts")
    @ResponseStatus(HttpStatus.CREATED)
    ShiftResponse create(@RequestBody ShiftRequest input, @AuthenticationPrincipal AuthenticatedStaff actor) {
        return ShiftResponse.from(shifts.create(input.toInput(), actor), hospitalTime.zone());
    }

    @PutMapping("/api/v1/shifts/{shiftId}")
    ShiftResponse update(@PathVariable UUID shiftId, @RequestBody ShiftRequest input,
            @AuthenticationPrincipal AuthenticatedStaff actor) {
        return ShiftResponse.from(shifts.update(shiftId, input.toInput(), actor), hospitalTime.zone());
    }

    @DeleteMapping("/api/v1/shifts/{shiftId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void delete(@PathVariable UUID shiftId, @AuthenticationPrincipal AuthenticatedStaff actor) {
        shifts.delete(shiftId, actor);
    }

    /** OpenAPI {@code NewShift} / {@code ShiftChanges}: {@code endsAt} veya {@code durationHours}. */
    record ShiftRequest(UUID physicianId, ShiftType shiftType, OffsetDateTime startsAt, OffsetDateTime endsAt,
            BigDecimal durationHours, String note, Long version) {
        ShiftInput toInput() {
            return new ShiftInput(physicianId, shiftType, startsAt == null ? null : startsAt.toInstant(),
                endsAt == null ? null : endsAt.toInstant(), durationHours, note, version);
        }
    }

    /** OpenAPI {@code PhysicianShift}; zamanlar hastane saat dilimiyle. */
    record ShiftResponse(UUID id, UUID physicianId, String physicianName, ShiftType shiftType, OffsetDateTime startsAt,
            OffsetDateTime endsAt, BigDecimal durationHours, String note, long version) {
        static ShiftResponse from(PhysicianShift shift, ZoneId zone) {
            return new ShiftResponse(shift.id(), shift.physicianId(), shift.physicianName(), shift.shiftType(),
                shift.startsAt().atZone(zone).toOffsetDateTime(), shift.endsAt().atZone(zone).toOffsetDateTime(),
                shift.durationHours(), shift.note(), shift.version());
        }
    }
}
