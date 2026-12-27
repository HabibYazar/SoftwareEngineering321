package org.hmscommunity.appointments.infrastructure;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.HashSet;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import org.hmscommunity.appointments.application.AppointmentNotFoundException;
import org.hmscommunity.appointments.application.AppointmentRepository;
import org.hmscommunity.appointments.application.PatientAlreadyBookedException;
import org.hmscommunity.appointments.application.ClinicianNotFoundException;
import org.hmscommunity.appointments.application.ScheduledAppointment;
import org.hmscommunity.appointments.application.SlotUnavailableException;
import org.hmscommunity.appointments.domain.Appointment;
import org.hmscommunity.appointments.domain.AppointmentStatus;
import org.hmscommunity.appointments.domain.AvailablePeriod;
import org.hmscommunity.appointments.domain.TimeSlot;
import org.hmscommunity.common.HospitalTime;
import org.hmscommunity.common.persistence.DatabaseAccess;
import org.hmscommunity.common.persistence.PostgresErrors;
import org.hmscommunity.security.AuthenticatedStaff;
import org.springframework.dao.DataAccessException;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;

/** Randevuları PostgreSQL'de saklar ({@code appointments}, {@code physician_working_hours}; V6). */
@Repository
class JdbcAppointmentRepository implements AppointmentRepository {

    private static final String COLUMNS = "id, patient_id, physician_id, starts_at, ends_at, status";

    private final DatabaseAccess database;
    private final HospitalTime hospitalTime;

    JdbcAppointmentRepository(DatabaseAccess database, HospitalTime hospitalTime) {
        this.database = database;
        this.hospitalTime = hospitalTime;
    }

    @Override
    public ZoneId hospitalZone() {
        return hospitalTime.zone();
    }

    @Override
    public boolean isBookable(UUID clinicianId) {
        return database.jdbc().sql("SELECT EXISTS (SELECT 1 FROM doctors WHERE id = ?)")
            .param(clinicianId).query(Boolean.class).single();
    }

    @Override
    public List<AvailablePeriod> availablePeriods(UUID clinicianId, Instant from, Instant to) {
        return database.jdbc().sql("SELECT starts_at, ends_at FROM physician_available_periods(?, ?, ?)")
            .params(clinicianId, utc(from), utc(to))
            .query((row, rowNumber) -> new AvailablePeriod(instant(row, "starts_at"), instant(row, "ends_at")))
            .list();
    }

    @Override
    public Set<Instant> occupiedStarts(UUID clinicianId, Instant from, Instant to) {
        return new HashSet<>(database.jdbc().sql("""
                SELECT starts_at FROM appointments
                WHERE physician_id = ? AND status <> 'CANCELLED' AND starts_at >= ? AND starts_at < ?
                """)
            .params(clinicianId, utc(from), utc(to))
            .query((row, rowNumber) -> instant(row, "starts_at"))
            .list());
    }

    @Override
    @Transactional
    public Appointment insert(Appointment appointment, AuthenticatedStaff actor) {
        database.bind(actor.accountId(), actor.sessionId());
        try {
            return database.jdbc().sql("""
                    INSERT INTO appointments (id, patient_id, physician_id, starts_at, ends_at, status)
                    VALUES (?, ?, ?, ?, ?, ?)
                    RETURNING\s""" + COLUMNS)
                .params(appointment.id(), appointment.patientId(), appointment.clinicianId(),
                    utc(appointment.startsAt()), utc(appointment.endsAt()), appointment.status().name())
                .query(JdbcAppointmentRepository::map)
                .single();
        } catch (DataAccessException failure) {
            throw translate(failure);
        }
    }

    @Override
    public Optional<Appointment> findForUpdate(UUID id) {
        return database.jdbc().sql("SELECT " + COLUMNS + " FROM appointments WHERE id = ? FOR UPDATE")
            .param(id)
            .query(JdbcAppointmentRepository::map)
            .optional();
    }

    @Override
    @Transactional
    public Appointment move(UUID id, TimeSlot slot, AuthenticatedStaff actor) {
        database.bind(actor.accountId(), actor.sessionId());
        try {
            return database.jdbc().sql("UPDATE appointments SET starts_at = ?, ends_at = ?, version = version + 1 "
                    + "WHERE id = ? RETURNING " + COLUMNS)
                .params(utc(slot.startsAt()), utc(slot.endsAt()), id)
                .query(JdbcAppointmentRepository::map)
                .optional()
                .orElseThrow(AppointmentNotFoundException::new);
        } catch (DataAccessException failure) {
            throw translate(failure);
        }
    }

    @Override
    public List<HistoricalClinician> historicalClinicians() {
        return database.jdbc().sql("""
                SELECT DISTINCT s.id, s.display_name, EXISTS (SELECT 1 FROM doctors d WHERE d.id = s.id) AS bookable
                FROM appointments a
                JOIN staff_members s ON s.id = a.physician_id
                ORDER BY s.display_name, s.id
                """)
            .query((row, number) -> new HistoricalClinician(
                row.getObject("id", UUID.class), row.getString("display_name"), row.getBoolean("bookable")))
            .list();
    }

    @Override
    public List<ScheduledAppointment> schedule(UUID clinicianId, Instant from, Instant to) {
        return database.jdbc().sql("""
                SELECT a.id, a.patient_id, a.physician_id, a.starts_at, a.ends_at, a.status,
                       p.first_name || ' ' || p.last_name AS patient_name, s.display_name AS clinician_name
                FROM appointments a
                JOIN patients p ON p.id = a.patient_id
                JOIN staff_members s ON s.id = a.physician_id
                WHERE a.physician_id = ? AND a.starts_at >= ? AND a.starts_at < ?
                ORDER BY a.starts_at, a.created_at, a.id
                """)
            .params(clinicianId, utc(from), utc(to))
            .query((row, rowNumber) -> new ScheduledAppointment(map(row, rowNumber), row.getString("patient_name"),
                row.getString("clinician_name")))
            .list();
    }

    @Override
    @Transactional
    public Appointment cancel(UUID id, AuthenticatedStaff actor) {
        database.bind(actor.accountId(), actor.sessionId());
        return database.jdbc().sql("UPDATE appointments SET status = 'CANCELLED', version = version + 1 "
                + "WHERE id = ? RETURNING " + COLUMNS)
            .param(id)
            .query(JdbcAppointmentRepository::map)
            .optional()
            .orElseThrow(AppointmentNotFoundException::new);
    }

    @Override
    @Transactional
    public Appointment changeStatus(UUID id, AppointmentStatus status, AuthenticatedStaff actor) {
        database.bind(actor.accountId(), actor.sessionId());
        return database.jdbc().sql("UPDATE appointments SET status = ?, version = version + 1 WHERE id = ? RETURNING " + COLUMNS)
            .params(status.name(), id)
            .query(JdbcAppointmentRepository::map)
            .optional()
            .orElseThrow(AppointmentNotFoundException::new);
    }

    @Override
    public boolean patientHasActiveAppointment(UUID patientId, Instant startsAt, UUID exceptAppointmentId) {
        return database.jdbc().sql("""
                SELECT EXISTS (SELECT 1 FROM appointments
                               WHERE patient_id = ? AND starts_at = ? AND status <> 'CANCELLED'
                                 AND id IS DISTINCT FROM ?)
                """)
            .params(patientId, utc(startsAt), exceptAppointmentId)
            .query(Boolean.class).single();
    }

    private static RuntimeException translate(DataAccessException failure) {
        if (PostgresErrors.violates(failure, "uq_appointments_active_slot")) {
            return new SlotUnavailableException();
        }
        // V17 (#305): eşzamanlı iki istekte ön kontrolü geçen ikinci randevu.
        if (PostgresErrors.violates(failure, "uq_appointments_patient_active_slot")) {
            return new PatientAlreadyBookedException();
        }
        if (PostgresErrors.hasSqlState(failure, PostgresErrors.PHYSICIAN_NOT_BOOKABLE)) {
            return new ClinicianNotFoundException();
        }
        return failure;
    }

    private static Appointment map(ResultSet row, int rowNumber) throws SQLException {
        return new Appointment(row.getObject("id", UUID.class), row.getObject("patient_id", UUID.class),
            row.getObject("physician_id", UUID.class), instant(row, "starts_at"), instant(row, "ends_at"),
            AppointmentStatus.valueOf(row.getString("status")));
    }

    private static Instant instant(ResultSet row, String column) throws SQLException {
        return row.getObject(column, OffsetDateTime.class).toInstant();
    }

    private static OffsetDateTime utc(Instant instant) {
        return instant.atOffset(ZoneOffset.UTC);
    }
}
