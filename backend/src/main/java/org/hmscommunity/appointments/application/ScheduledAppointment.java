package org.hmscommunity.appointments.application;

import org.hmscommunity.appointments.domain.Appointment;

/** Günlük programda gösterilen randevu: randevunun kendisi ile hasta ve doktorun görünen adı. */
public record ScheduledAppointment(Appointment appointment, String patientName, String clinicianName) {
}
