package org.hmscommunity.testsupport;

import java.time.DayOfWeek;
import java.time.Instant;
import java.time.LocalTime;
import java.time.ZoneId;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.stream.Collectors;
import org.hmscommunity.appointments.application.AppointmentRepository;
import org.hmscommunity.appointments.application.PatientAlreadyBookedException;
import org.hmscommunity.appointments.application.ScheduledAppointment;
import org.hmscommunity.appointments.application.SlotUnavailableException;
import org.hmscommunity.appointments.domain.Appointment;
import org.hmscommunity.appointments.domain.AppointmentStatus;
import org.hmscommunity.appointments.domain.AvailablePeriod;
import org.hmscommunity.appointments.domain.TimeSlot;
import org.hmscommunity.appointments.domain.WorkingInterval;
import org.hmscommunity.security.AuthenticatedStaff;

/**
 * Veritabanısız testlerde randevu kalıcılığını taklit eden test dublörü. Kısmi UNIQUE indeksin anlamını
 * (doktor + başlangıç, iptal edilmemişler) senkronize bir kontrolle taklit eder; gerçek indeks ve
 * tetikleyiciler PostgreSQL entegrasyon testlerinde doğrulanır.
 */
public class InMemoryAppointmentRepository implements AppointmentRepository {

    public static final ZoneId ZONE = ZoneId.of("Europe/Istanbul");
    /** Hafta içi 09:00-12:00 ve 13:00-17:00 çalışan sentetik doktor. */
    public static final UUID CLINICIAN = UUID.fromString("5e0d0000-0000-4000-8000-0000000000c1");
    /** Aynı saatlerde çalışan ikinci sentetik doktor (#305: hasta başka doktorla da çift randevu alamaz). */
    public static final UUID OTHER_CLINICIAN = UUID.fromString("5e0d0000-0000-4000-8000-0000000000c2");
    public static final List<WorkingInterval> WEEKDAY_HOURS = List.of(
        new WorkingInterval(LocalTime.of(9, 0), LocalTime.of(12, 0)),
        new WorkingInterval(LocalTime.of(13, 0), LocalTime.of(17, 0)));

    private final Map<UUID, Appointment> appointments = new ConcurrentHashMap<>();
    private final Map<UUID, List<AvailablePeriod>> shifts = new ConcurrentHashMap<>();

    @Override
    public ZoneId hospitalZone() {
        return ZONE;
    }

    @Override
    public boolean isBookable(UUID clinicianId) {
        return CLINICIAN.equals(clinicianId) || OTHER_CLINICIAN.equals(clinicianId);
    }

    /** Haftalık saatler: hafta içi WEEKDAY_HOURS; vardiyalar {@link #addShift} ile eklenir (#320). */
    @Override
    public List<AvailablePeriod> availablePeriods(UUID clinicianId, Instant from, Instant to) {
        if (!isBookable(clinicianId)) {
            return List.of();
        }
        List<AvailablePeriod> periods = new ArrayList<>();
        for (LocalDate day = from.atZone(ZONE).toLocalDate(); !day.isAfter(to.atZone(ZONE).toLocalDate()); day = day.plusDays(1)) {
            if (day.getDayOfWeek().getValue() <= 5) {
                for (WorkingInterval interval : WEEKDAY_HOURS) {
                    periods.add(new AvailablePeriod(day.atTime(interval.startsAt()).atZone(ZONE).toInstant(),
                        day.atTime(interval.endsAt()).atZone(ZONE).toInstant()));
                }
            }
        }
        periods.addAll(shifts.getOrDefault(clinicianId, List.of()));
        return periods.stream()
            .map(p -> new AvailablePeriod(p.startsAt().isBefore(from) ? from : p.startsAt(), p.endsAt().isAfter(to) ? to : p.endsAt()))
            .filter(p -> p.startsAt().isBefore(p.endsAt()))
            .sorted(Comparator.comparing(AvailablePeriod::startsAt))
            .toList();
    }

    /** Vardiya ekler (V20 physician_shifts). */
    public void addShift(UUID clinicianId, Instant startsAt, Instant endsAt) {
        shifts.computeIfAbsent(clinicianId, id -> new ArrayList<>()).add(new AvailablePeriod(startsAt, endsAt));
    }

    @Override
    public Set<Instant> occupiedStarts(UUID clinicianId, Instant from, Instant to) {
        return appointments.values().stream()
            .filter(a -> a.clinicianId().equals(clinicianId) && a.status() != AppointmentStatus.CANCELLED)
            .map(Appointment::startsAt)
            .filter(start -> !start.isBefore(from) && start.isBefore(to))
            .collect(Collectors.toSet());
    }

    @Override
    public synchronized Appointment insert(Appointment appointment, AuthenticatedStaff actor) {
        requireFree(appointment);
        appointments.put(appointment.id(), appointment);
        return appointment;
    }

    @Override
    public Optional<Appointment> findForUpdate(UUID id) {
        return Optional.ofNullable(appointments.get(id));
    }

    @Override
    public Appointment cancel(UUID id, AuthenticatedStaff actor) {
        setStatus(id, AppointmentStatus.CANCELLED);
        return appointments.get(id);
    }

    @Override
    public Appointment changeStatus(UUID id, AppointmentStatus status, AuthenticatedStaff actor) {
        setStatus(id, status);
        return appointments.get(id);
    }

    @Override
    public synchronized Appointment move(UUID id, TimeSlot slot, AuthenticatedStaff actor) {
        Appointment current = appointments.get(id);
        Appointment moved = new Appointment(id, current.patientId(), current.clinicianId(), slot.startsAt(), slot.endsAt(),
            current.status());
        requireFree(moved);
        appointments.put(id, moved);
        return moved;
    }

    @Override
    public List<ScheduledAppointment> schedule(UUID clinicianId, Instant from, Instant to) {
        return appointments.values().stream()
            .filter(a -> a.clinicianId().equals(clinicianId) && !a.startsAt().isBefore(from) && a.startsAt().isBefore(to))
            .sorted(Comparator.comparing(Appointment::startsAt))
            .map(a -> new ScheduledAppointment(a, "Deneme Hastaoğlu", "Dr. Deneme Hekim"))
            .toList();
    }

    /** Like the SQL adapter: every clinician that has an appointment, bookable or not. */
    @Override
    public List<HistoricalClinician> historicalClinicians() {
        return appointments.values().stream().map(Appointment::clinicianId).distinct().sorted()
            .map(id -> new HistoricalClinician(id, "Dr. Deneme Hekim", true)).toList();
    }

    public Appointment get(UUID id) {
        return appointments.get(id);
    }

    /** Muayene modülünün (US-15) yaptığı durum değişikliğini taklit eder. */
    public void setStatus(UUID id, AppointmentStatus status) {
        appointments.computeIfPresent(id, (key, a) ->
            new Appointment(a.id(), a.patientId(), a.clinicianId(), a.startsAt(), a.endsAt(), status));
    }

    public int count() {
        return appointments.size();
    }

    public void clear() {
        appointments.clear();
    }

    @Override
    public boolean patientHasActiveAppointment(UUID patientId, Instant startsAt, UUID exceptAppointmentId) {
        return appointments.values().stream().anyMatch(a -> !a.id().equals(exceptAppointmentId)
            && a.patientId().equals(patientId) && a.startsAt().equals(startsAt) && a.status() != AppointmentStatus.CANCELLED);
    }

    /** Veritabanındaki iki kısmi UNIQUE indeksi (doktor + saat, hasta + saat; iptaller hariç) taklit eder. */
    private void requireFree(Appointment candidate) {
        boolean taken = appointments.values().stream().anyMatch(a -> !a.id().equals(candidate.id())
            && a.clinicianId().equals(candidate.clinicianId()) && a.startsAt().equals(candidate.startsAt())
            && a.status() != AppointmentStatus.CANCELLED);
        if (taken) {
            throw new SlotUnavailableException();
        }
        if (patientHasActiveAppointment(candidate.patientId(), candidate.startsAt(), candidate.id())) {
            throw new PatientAlreadyBookedException();
        }
    }
}
