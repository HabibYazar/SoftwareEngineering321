package org.hmscommunity.appointments.api;

import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.util.UUID;
import org.hmscommunity.appointments.application.ScheduledAppointment;
import org.hmscommunity.appointments.domain.Appointment;
import org.hmscommunity.appointments.domain.AppointmentStatus;

/** OpenAPI {@code AppointmentScheduleItem}: program satırında hasta adı, zaman ve durum. */
public record ScheduleItemResponse(UUID id, UUID patientId, String patientName, UUID clinicianId, String clinicianName,
        OffsetDateTime startsAt, OffsetDateTime endsAt, AppointmentStatus status) {

    static ScheduleItemResponse from(ScheduledAppointment item, ZoneId zone) {
        Appointment appointment = item.appointment();
        return new ScheduleItemResponse(appointment.id(), appointment.patientId(), item.patientName(),
            appointment.clinicianId(), item.clinicianName(), appointment.startsAt().atZone(zone).toOffsetDateTime(),
            appointment.endsAt().atZone(zone).toOffsetDateTime(), appointment.status());
    }
}
