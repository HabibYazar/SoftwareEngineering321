package org.hmscommunity.appointments.application;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import org.hmscommunity.appointments.domain.Appointment;
import org.hmscommunity.appointments.domain.AppointmentStatus;
import org.hmscommunity.appointments.domain.DaySlot;
import org.hmscommunity.appointments.domain.SlotCalendar;
import org.hmscommunity.appointments.domain.TimeSlot;
import org.hmscommunity.common.web.FieldViolation;
import org.hmscommunity.common.web.RequestValidationException;
import org.hmscommunity.patients.application.PatientNotFoundException;
import org.hmscommunity.patients.application.PatientRepository;
import org.hmscommunity.security.AuthenticatedStaff;
import org.hmscommunity.security.audit.AuditService;
import org.hmscommunity.security.audit.AuditService.AccessChannel;
import org.hmscommunity.staff.PhysicianIdentity;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Randevu iş kuralları. Her metot tek bir veritabanı işleminde çalışır; randevu değişikliği ile
 * denetim kaydı birlikte kalıcı olur ya da birlikte geri alınır.
 */
@Service
@Transactional
public class AppointmentService {

    private final AppointmentRepository appointments;
    private final PatientRepository patients;
    private final PhysicianIdentity physicians;
    private final AuditService audit;
    private final Clock clock;

    public AppointmentService(AppointmentRepository appointments, PatientRepository patients,
            PhysicianIdentity physicians, AuditService audit, Clock clock) {
        this.appointments = appointments;
        this.patients = patients;
        this.physicians = physicians;
        this.audit = audit;
        this.clock = clock;
    }

    public ZoneId hospitalZone() {
        return appointments.hospitalZone();
    }

    /** Historical appointment lookup does not make inactive doctors bookable. */
    public List<AppointmentRepository.HistoricalClinician> historicalClinicians() {
        return appointments.historicalClinicians();
    }

    /** US-11 / US-25 (#320): doktorun o günkü çalışma saatleri ve vardiyaları içindeki, dolu ve geçmiş olmayan slotları. */
    public List<TimeSlot> availableSlots(UUID clinicianId, LocalDate date) {
        requireBookable(clinicianId);
        ZoneId zone = appointments.hospitalZone();
        Instant now = clock.instant();
        Instant dayStart = date.atStartOfDay(zone).toInstant();
        Instant dayEnd = date.plusDays(1).atStartOfDay(zone).toInstant();
        Set<Instant> occupied = appointments.occupiedStarts(clinicianId, dayStart, dayEnd);
        return SlotCalendar.slots(appointments.availablePeriods(clinicianId, dayStart, dayEnd)).stream()
            .filter(slot -> slot.startsAt().isAfter(now) && !occupied.contains(slot.startsAt()))
            .toList();
    }

    /**
     * Randevu ekranı için günün tüm slotları: müsait, dolu veya kullanılamaz. Dolu slotun hastası dönmez. Seçimin
     * geçerliliği yine {@link #book} içinde ve veritabanının benzersizlik kısıtıyla denetlenir.
     */
    public List<DaySlot> daySlots(UUID clinicianId, LocalDate date) {
        requireBookable(clinicianId);
        ZoneId zone = appointments.hospitalZone();
        Instant dayStart = date.atStartOfDay(zone).toInstant();
        Instant dayEnd = date.plusDays(1).atStartOfDay(zone).toInstant();
        return DaySlot.of(appointments.availablePeriods(clinicianId, dayStart, dayEnd),
            appointments.occupiedStarts(clinicianId, dayStart, dayEnd), clock.instant());
    }

    /**
     * US-11 (#185): randevu oluşturma. Kurallar önce burada (anlaşılır hata için) uygulanır; eşzamanlı iki
     * istekte ikincisini veritabanındaki kısmi UNIQUE indeksler reddeder: doktorun slotu doluysa
     * 409 SLOT_UNAVAILABLE, hastanın aynı saatte başka aktif randevusu varsa 409 PATIENT_ALREADY_BOOKED (#305).
     */
    public Appointment book(UUID patientId, UUID clinicianId, Instant startsAt, Instant endsAt,
            AuthenticatedStaff actor) {
        TimeSlot slot = requireWellFormedFutureSlot(startsAt, endsAt);
        if (patients.findById(patientId).isEmpty()) {
            throw new PatientNotFoundException();
        }
        requireOpenSlot(clinicianId, slot);
        requirePatientFree(patientId, slot, null);
        return appointments.insert(Appointment.schedule(UUID.randomUUID(), patientId, clinicianId, slot), actor);
    }
  
/**
     * US-12 (#176), US-16 (#112, FR-16.4, FR-16.7, DR-16.2): randevu iptali. SCHEDULED randevu ve
     * muayeneden önce ayrılan hastanın WAITING randevusu iptal edilebilir; muayenesi başlamış,
     * tamamlanmış, gelinmemiş (NO_SHOW) veya zaten iptal edilmiş randevu 409 alır. İptal,
     * veritabanında ayrı bir RECORD_CANCEL kaydı üretir.
     */
    public Appointment cancel(UUID appointmentId, AuthenticatedStaff actor) {
        Appointment appointment = appointments.findForUpdate(appointmentId)
            .orElseThrow(AppointmentNotFoundException::new);
        if (appointment.status() != AppointmentStatus.SCHEDULED
                && appointment.status() != AppointmentStatus.WAITING) {
            throw new AppointmentStateException(appointment.status());
        }
        return appointments.cancel(appointmentId, actor);
    }
  
    /**
     * US-16 (#112, #361): records that the patient has arrived; the appointment becomes WAITING. Allowed for a
     * SCHEDULED appointment, and for a NO_SHOW one when the patient comes late or was marked by mistake; in both
     * cases only on the day of the appointment in the hospital time zone (FR-16.6, FR-16.11). Otherwise 409.
     */
    public Appointment checkIn(UUID appointmentId, AuthenticatedStaff actor) {
        Appointment appointment = appointments.findForUpdate(appointmentId).orElseThrow(AppointmentNotFoundException::new);
        if (appointment.status() != AppointmentStatus.SCHEDULED && appointment.status() != AppointmentStatus.NO_SHOW) {
            throw new AppointmentStateException(appointment.status());
        }
        ZoneId zone = appointments.hospitalZone();
        if (!appointment.startsAt().atZone(zone).toLocalDate().equals(clock.instant().atZone(zone).toLocalDate())) {
            throw new AppointmentStateException("Arrival can only be recorded on the day of the appointment.");
        }
        return appointments.changeStatus(appointmentId, AppointmentStatus.WAITING, actor);
    }

    /**
     * US-16 (#361): records that the patient did not come (SCHEDULED -> NO_SHOW). 409 for any other status and
     * before the start time. Past appointments are never marked automatically (FR-15.10).
     */
    public Appointment markNoShow(UUID appointmentId, AuthenticatedStaff actor) {
        Appointment appointment = requireScheduled(appointmentId);
        if (appointment.startsAt().isAfter(clock.instant())) {
            throw new AppointmentStateException("The appointment time has not passed yet.");
        }
        return appointments.changeStatus(appointmentId, AppointmentStatus.NO_SHOW, actor);
    }

    /**
     * US-13 (#98): randevuyu aynı doktorun başka bir boş slotuna taşır. US-11 ile aynı uygunluk kuralları geçerlidir
     * ve yalnızca SCHEDULED randevu taşınabilir. Hata durumunda özgün randevu değişmeden kalır.
     */
    public Appointment reschedule(UUID appointmentId, Instant startsAt, Instant endsAt, AuthenticatedStaff actor) {
        TimeSlot slot = requireWellFormedFutureSlot(startsAt, endsAt);
        Appointment current = requireScheduled(appointmentId);
        if (current.startsAt().equals(slot.startsAt())) {
            return current;
        }
        requireOpenSlot(current.clinicianId(), slot);
        requirePatientFree(current.patientId(), slot, appointmentId);
        return appointments.move(appointmentId, slot, actor);
    }

    /**
     * US-14 (#103): bir doktorun günlük programı, zaman sırasıyla.
     *
     * <p>Hekim yalnızca kendi programını görür; kimliği istekten değil oturumundan belirlenir ve başka bir
     * doktorun kimliği gönderilirse 403 alır. Tüm programları görme izni olan roller (US-12/US-13 için
     * Receptionist) doktoru belirtmelidir. Programda adı görünen her hasta için görüntüleme denetlenir (US-03).
     *
     * @param clinicianId istenen doktor; hekimler için isteğe bağlıdır
     * @param date hastane saat dilimindeki gün; verilmezse bugün
     * @param mayViewAny çağıranın {@code APPOINTMENT_VIEW} izni var mı
     */
    public List<ScheduledAppointment> dailySchedule(UUID clinicianId, LocalDate date, boolean mayViewAny,
            AuthenticatedStaff actor) {
        UUID target = scheduleOwner(clinicianId, mayViewAny, actor);
        ZoneId zone = appointments.hospitalZone();
        LocalDate day = date != null ? date : clock.instant().atZone(zone).toLocalDate();
        List<ScheduledAppointment> schedule = appointments.schedule(target,
            day.atStartOfDay(zone).toInstant(), day.plusDays(1).atStartOfDay(zone).toInstant());
        schedule.stream().map(item -> item.appointment().patientId()).distinct()
            .forEach(patientId -> audit.patientRecordViewed(actor, patientId, AccessChannel.SCHEDULE));
        return schedule;
    }

    private UUID scheduleOwner(UUID clinicianId, boolean mayViewAny, AuthenticatedStaff actor) {
        if (mayViewAny && clinicianId != null) {
            return clinicianId;
        }
        UUID own = physicians.physicianIdOf(actor.accountId()).orElse(null);
        if (mayViewAny && own == null) {
            throw new RequestValidationException(List.of(new FieldViolation("clinicianId", "NotNull", "must not be null")));
        }
        if (own == null || (clinicianId != null && !clinicianId.equals(own))) {
            throw new AccessDeniedException("Physicians may only view their own schedule");
        }
        return own;
    }

    private Appointment requireScheduled(UUID appointmentId) {
        return requireStatus(appointmentId, Set.of(AppointmentStatus.SCHEDULED));
    }

    private Appointment requireStatus(UUID appointmentId, Set<AppointmentStatus> allowed) {
        Appointment appointment = appointments.findForUpdate(appointmentId)
            .orElseThrow(AppointmentNotFoundException::new);
        if (!allowed.contains(appointment.status())) {
            throw new AppointmentStateException(appointment.status());
        }
        return appointment;
    }

    /** Biçim kuralları: tam 15 dakika, çeyrek saate hizalı ve gelecekte. Tüm hatalar birlikte döner. */
    private TimeSlot requireWellFormedFutureSlot(Instant startsAt, Instant endsAt) {
        TimeSlot slot = TimeSlot.startingAt(startsAt);
        List<FieldViolation> violations = new ArrayList<>();
        if (!TimeSlot.isAligned(startsAt)) {
            violations.add(new FieldViolation("startsAt", "SlotAlignment", "must start on a quarter of an hour"));
        }
        if (!startsAt.isAfter(clock.instant())) {
            violations.add(new FieldViolation("startsAt", "InPast", "must be in the future"));
        }
        if (!slot.endsAt().equals(endsAt)) {
            violations.add(new FieldViolation("endsAt", "SlotDuration", "must be exactly 15 minutes after startsAt"));
        }
        if (!violations.isEmpty()) {
            throw new RequestValidationException(violations);
        }
        return slot;
    }

    /**
     * US-11 ve US-13'ün ortak kuralı: doktor randevu verilebilir, slot çalışma saatlerinin veya bir vardiyanın
     * (#320) içinde ve boş olmalıdır.
     */
    private void requireOpenSlot(UUID clinicianId, TimeSlot slot) {
        requireBookable(clinicianId);
        if (!SlotCalendar.isWithin(slot, appointments.availablePeriods(clinicianId, slot.startsAt(), slot.endsAt()))) {
            throw new RequestValidationException(List.of(new FieldViolation("startsAt", "OutsideWorkingHours",
                "must be within the clinician's working hours or shifts")));
        }
        if (!appointments.occupiedStarts(clinicianId, slot.startsAt(), slot.endsAt()).isEmpty()) {
            throw new SlotUnavailableException();
        }
    }

    /** #305: hasta aynı başlangıç saatinde, başka doktorla da olsa, ikinci aktif randevu alamaz. */
    private void requirePatientFree(UUID patientId, TimeSlot slot, UUID exceptAppointmentId) {
        if (appointments.patientHasActiveAppointment(patientId, slot.startsAt(), exceptAppointmentId)) {
            throw new PatientAlreadyBookedException();
        }
    }

    private void requireBookable(UUID clinicianId) {
        if (!appointments.isBookable(clinicianId)) {
            throw new ClinicianNotFoundException();
        }
    }
}
