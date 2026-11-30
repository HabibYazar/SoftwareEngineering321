package org.hmscommunity.appointments.api;

import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.util.UUID;
import org.hmscommunity.appointments.domain.Appointment;
import org.hmscommunity.appointments.domain.AppointmentStatus;

/** OpenAPI {@code Appointment}; zamanlar hastanenin saat dilimiyle döner. */
public record AppointmentResponse(UUID id, UUID patientId, UUID clinicianId, OffsetDateTime startsAt,
        OffsetDateTime endsAt, AppointmentStatus status) {

    static AppointmentResponse from(Appointment appointment, ZoneId zone) {
        return new AppointmentResponse(appointment.id(), appointment.patientId(), appointment.clinicianId(),
            appointment.startsAt().atZone(zone).toOffsetDateTime(),
            appointment.endsAt().atZone(zone).toOffsetDateTime(), appointment.status());
    }
}
