package org.hmscommunity.appointments.api;

import jakarta.validation.Valid;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.List;
import java.util.UUID;
import org.hmscommunity.appointments.application.AppointmentService;
import org.hmscommunity.security.AuthenticatedStaff;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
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

    /** US-11 (#185): doktorun o günkü boş 15 dakikalık slotları. */
    @GetMapping("/available-slots")
    public List<SlotResponse> availableSlots(@RequestParam UUID clinicianId,
            @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate date) {
        ZoneId zone = appointments.hospitalZone();
        return appointments.availableSlots(clinicianId, date).stream()
            .map(slot -> SlotResponse.from(slot, zone)).toList();
    }

    /** US-11 (#185): randevu oluşturma; dolu slotta 409 SLOT_UNAVAILABLE. */
    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public AppointmentResponse book(@Valid @RequestBody NewAppointmentRequest request,
            @AuthenticationPrincipal AuthenticatedStaff actor) {
        return AppointmentResponse.from(appointments.book(request.patientId(), request.clinicianId(),
            request.startsAt().toInstant(), request.endsAt().toInstant(), actor), appointments.hospitalZone());
    }

    /** US-12 (#176): randevu iptali; yalnızca SCHEDULED randevu, aksi halde 409. */
    @PostMapping("/{appointmentId}/cancel")
    public AppointmentResponse cancel(@PathVariable UUID appointmentId,
            @AuthenticationPrincipal AuthenticatedStaff actor) {
        return AppointmentResponse.from(appointments.cancel(appointmentId, actor), appointments.hospitalZone());
    }
}
