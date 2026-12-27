package org.hmscommunity.appointments.domain;

/** OpenAPI {@code Appointment.status}; veritabanındaki {@code appointments.status} ile aynıdır. */
public enum AppointmentStatus {
    SCHEDULED,
    /** US-16 (#112, #361): the patient has arrived and waits for the examination (V27). */
    WAITING,
    IN_EXAMINATION,
    CANCELLED,
    COMPLETED,
    /** US-16 (#361): the patient did not come; set only after the start time (V29). */
    NO_SHOW
}
