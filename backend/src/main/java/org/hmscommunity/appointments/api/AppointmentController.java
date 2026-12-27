package org.hmscommunity.appointments.api;

import jakarta.validation.Valid;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.util.List;
import java.util.UUID;
import org.hmscommunity.appointments.application.AppointmentRepository.HistoricalClinician;
import org.hmscommunity.appointments.application.AppointmentService;
import org.hmscommunity.appointments.domain.SlotStatus;
import org.hmscommunity.security.AuthenticatedStaff;
import org.hmscommunity.security.authentication.StaffAuthenticationToken;
import org.hmscommunity.security.authorization.Permission;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/** Randevu uç noktaları. Rol/izin kontrolü güvenlik filtre zincirinde (US-02) ve veritabanında yapılır. */
@RestController
@RequestMapping("/api/v1/appointments")
public class AppointmentController {

    private final AppointmentService appointments;

    public AppointmentController(AppointmentService appointments) {
        this.appointments = appointments;
    }

    /**
     * US-05: doctors that have appointments, including deactivated doctors, so their existing appointments stay
     * reachable. The filter chain already requires APPOINTMENT_VIEW; the check is repeated here as defence in depth.
     */
    @GetMapping("/history-clinicians")
    public List<HistoricalClinician> historyClinicians(StaffAuthenticationToken authentication) {
        if (!authentication.getAuthorities().contains(new SimpleGrantedAuthority(Permission.APPOINTMENT_VIEW.authority()))) {
            throw new AccessDeniedException("Appointment viewing permission required");
        }
        return appointments.historicalClinicians();
    }

    /** US-11 (#185): doktorun o günkü boş 15 dakikalık slotları. */
    @GetMapping("/available-slots")
    public List<SlotResponse> availableSlots(@RequestParam UUID clinicianId,
            @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate date) {
        ZoneId zone = appointments.hospitalZone();
        return appointments.availableSlots(clinicianId, date).stream()
            .map(slot -> SlotResponse.from(slot, zone)).toList();
    }

    /** Randevu ekranı: günün tüm slotları ve durumları (müsait, dolu, kullanılamaz). */
    @GetMapping("/slots")
    public List<DaySlotResponse> slots(@RequestParam UUID clinicianId,
            @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate date) {
        ZoneId zone = appointments.hospitalZone();
        return appointments.daySlots(clinicianId, date).stream()
            .map(item -> new DaySlotResponse(item.slot().startsAt().atZone(zone).toOffsetDateTime(),
                item.slot().endsAt().atZone(zone).toOffsetDateTime(), item.status()))
            .toList();
    }

    /** OpenAPI {@code DaySlot}. */
    public record DaySlotResponse(OffsetDateTime startsAt, OffsetDateTime endsAt, SlotStatus status) {
    }

    /** US-11 (#185): randevu oluşturma; dolu slotta 409 SLOT_UNAVAILABLE. */
    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public AppointmentResponse book(@Valid @RequestBody NewAppointmentRequest request,
            @AuthenticationPrincipal AuthenticatedStaff actor) {
        return AppointmentResponse.from(appointments.book(request.patientId(), request.clinicianId(),
            request.startsAt().toInstant(), request.endsAt().toInstant(), actor), appointments.hospitalZone());
    }

    /** US-14 (#103): hekimin kendi günlük programı (varsayılan: bugün); Receptionist için seçilen doktorun programı. */
    @GetMapping
    public List<ScheduleItemResponse> schedule(@RequestParam(required = false) UUID clinicianId,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate date,
            StaffAuthenticationToken authentication) {
        boolean mayViewAny = authentication.getAuthorities()
            .contains(new SimpleGrantedAuthority(Permission.APPOINTMENT_VIEW.authority()));
        ZoneId zone = appointments.hospitalZone();
        return appointments.dailySchedule(clinicianId, date, mayViewAny, authentication.getPrincipal()).stream()
            .map(item -> ScheduleItemResponse.from(item, zone)).toList();
    }

    /** US-13 (#98): randevuyu aynı doktorun başka bir boş slotuna taşıma. */
    @PostMapping("/{appointmentId}/reschedule")
    public AppointmentResponse reschedule(@PathVariable UUID appointmentId, @Valid @RequestBody RescheduleRequest request,
            @AuthenticationPrincipal AuthenticatedStaff actor) {
        return AppointmentResponse.from(appointments.reschedule(appointmentId, request.startsAt().toInstant(),
            request.endsAt().toInstant(), actor), appointments.hospitalZone());
    }

    /** US-12 (#176), US-16 (#112): randevu iptali; SCHEDULED veya WAITING randevu, aksi halde 409. */
    @PostMapping("/{appointmentId}/cancel")
    public AppointmentResponse cancel(@PathVariable UUID appointmentId,
            @AuthenticationPrincipal AuthenticatedStaff actor) {
        return AppointmentResponse.from(appointments.cancel(appointmentId, actor), appointments.hospitalZone());
    }

    /** US-16 (#112, #361): the patient has arrived (SCHEDULED or NO_SHOW of today -> WAITING), otherwise 409. */
    @PostMapping("/{appointmentId}/check-in")
    public AppointmentResponse checkIn(@PathVariable UUID appointmentId, @AuthenticationPrincipal AuthenticatedStaff actor) {
        return AppointmentResponse.from(appointments.checkIn(appointmentId, actor), appointments.hospitalZone());
    }

    /** US-16 (#361): the patient did not come (SCHEDULED -> NO_SHOW after the start time), otherwise 409. */
    @PostMapping("/{appointmentId}/no-show")
    public AppointmentResponse noShow(@PathVariable UUID appointmentId, @AuthenticationPrincipal AuthenticatedStaff actor) {
        return AppointmentResponse.from(appointments.markNoShow(appointmentId, actor), appointments.hospitalZone());
    }
}
