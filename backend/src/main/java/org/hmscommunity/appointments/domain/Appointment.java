package org.hmscommunity.appointments.domain;

import java.time.Instant;
import java.util.Objects;
import java.util.UUID;

/** Bir hastanın bir doktorla 15 dakikalık randevusu. */
public record Appointment(UUID id, UUID patientId, UUID clinicianId, Instant startsAt, Instant endsAt,
        AppointmentStatus status) {

    public Appointment {
        Objects.requireNonNull(id, "id");
        Objects.requireNonNull(patientId, "patientId");
        Objects.requireNonNull(clinicianId, "clinicianId");
        Objects.requireNonNull(startsAt, "startsAt");
        Objects.requireNonNull(endsAt, "endsAt");
        Objects.requireNonNull(status, "status");
    }

    public static Appointment schedule(UUID id, UUID patientId, UUID clinicianId, TimeSlot slot) {
        return new Appointment(id, patientId, clinicianId, slot.startsAt(), slot.endsAt(), AppointmentStatus.SCHEDULED);
    }
}
