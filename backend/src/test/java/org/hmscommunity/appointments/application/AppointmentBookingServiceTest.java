package org.hmscommunity.appointments.application;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import org.hmscommunity.appointments.domain.Appointment;
import org.hmscommunity.appointments.domain.AppointmentStatus;
import org.hmscommunity.appointments.domain.TimeSlot;
import org.hmscommunity.common.web.FieldViolation;
import org.hmscommunity.common.web.RequestValidationException;
import org.hmscommunity.patients.application.PatientNotFoundException;
import org.hmscommunity.patients.domain.Patient;
import org.hmscommunity.security.AuthenticatedStaff;
import org.hmscommunity.security.StaffRole;
import org.hmscommunity.security.audit.AuditService;
import org.hmscommunity.testsupport.InMemoryAppointmentRepository;
import org.hmscommunity.testsupport.InMemoryPatientRepository;
import org.hmscommunity.testsupport.MutableClock;
import org.hmscommunity.testsupport.RecordingAuditEventStore;
import org.hmscommunity.testsupport.SyntheticPatients;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

/** US-11 (#185): slot sunma ve randevu oluşturma kuralları. */
class AppointmentBookingServiceTest {

    private static final UUID CLINICIAN = InMemoryAppointmentRepository.CLINICIAN;
    private static final AuthenticatedStaff RECEPTIONIST =
        new AuthenticatedStaff(UUID.randomUUID(), "test.receptionist", StaffRole.RECEPTIONIST, UUID.randomUUID());
    /** 1 Aralık 2026 Salı, İstanbul saatiyle 08:00. */
    private static final Instant NOW = Instant.parse("2026-12-01T05:00:00Z");
    private static final LocalDate TUESDAY = LocalDate.of(2026, 12, 1);
    private static final Instant TEN = Instant.parse("2026-12-01T07:00:00Z");

    private final MutableClock clock = new MutableClock(NOW);
    private final InMemoryAppointmentRepository appointments = new InMemoryAppointmentRepository();
    private final InMemoryPatientRepository patients = new InMemoryPatientRepository();
    private final AppointmentService service = new AppointmentService(appointments, patients, account -> Optional.empty(),
        new AuditService(new RecordingAuditEventStore(), clock), clock);
    private UUID patientId;

    @BeforeEach
    void registerPatient() {
        patientId = patients.insert(Patient.create(UUID.randomUUID(), SyntheticPatients.NATIONAL_ID,
            SyntheticPatients.mildDetails()), RECEPTIONIST).id();
    }

    /** #320: vardiya haftalık saatlerin dışında da boş slot üretir ve o slota randevu verilir. */
    @Test
    void shiftsAddSlotsOutsideTheWeeklyHours() {
        Instant evening = Instant.parse("2026-12-01T17:00:00Z");
        assertThatThrownBy(() -> book(evening)).isInstanceOf(RequestValidationException.class);

        appointments.addShift(CLINICIAN, evening, evening.plusSeconds(3600));

        assertThat(service.availableSlots(CLINICIAN, TUESDAY)).extracting(TimeSlot::startsAt)
            .contains(evening, evening.plusSeconds(2700)).doesNotContain(evening.plusSeconds(3600));
        assertThat(book(evening).startsAt()).isEqualTo(evening);
    }

    /** #305: aynı hasta aynı başlangıçta başka doktordan randevu alamaz; iptal edilen randevu saati tutmaz. */
    @Test
    void patientCannotBeBookedTwiceAtTheSameStartEvenWithAnotherClinician() {
        Appointment first = book(TEN);

        assertThatThrownBy(() -> service.book(patientId, InMemoryAppointmentRepository.OTHER_CLINICIAN, TEN,
                TEN.plusSeconds(900), RECEPTIONIST))
            .isInstanceOfSatisfying(PatientAlreadyBookedException.class, ex -> {
                assertThat(ex.code()).isEqualTo("PATIENT_ALREADY_BOOKED");
                assertThat(ex.status().value()).isEqualTo(409);
            });
        assertThat(appointments.count()).isEqualTo(1);

        service.cancel(first.id(), RECEPTIONIST);
        assertThat(service.book(patientId, InMemoryAppointmentRepository.OTHER_CLINICIAN, TEN, TEN.plusSeconds(900),
            RECEPTIONIST).clinicianId()).isEqualTo(InMemoryAppointmentRepository.OTHER_CLINICIAN);
    }

    private Appointment book(Instant start) {
        return service.book(patientId, CLINICIAN, start, start.plus(TimeSlot.LENGTH), RECEPTIONIST);
    }

    private void assertRejected(Instant start, Instant end, String field, String code) {
        assertThatThrownBy(() -> service.book(patientId, CLINICIAN, start, end, RECEPTIONIST))
            .isInstanceOfSatisfying(RequestValidationException.class, ex ->
                assertThat(ex.violations()).extracting(FieldViolation::field, FieldViolation::code)
                    .contains(org.assertj.core.groups.Tuple.tuple(field, code)));
        assertThat(appointments.count()).isZero();
    }

    @Test
    void offersEveryFreeSlotInsideWorkingHours() {
        List<TimeSlot> slots = service.availableSlots(CLINICIAN, TUESDAY);

        // 09:00-12:00 (12 slot) + 13:00-17:00 (16 slot).
        assertThat(slots).hasSize(28);
        assertThat(slots.getFirst().startsAt()).isEqualTo(Instant.parse("2026-12-01T06:00:00Z"));
        assertThat(slots.getLast().endsAt()).isEqualTo(Instant.parse("2026-12-01T14:00:00Z"));
    }

    @Test
    void doesNotOfferOccupiedOrPastSlotsOrDaysOff() {
        book(TEN);
        clock.advance(Duration.ofMinutes(100)); // 09:40

        List<TimeSlot> slots = service.availableSlots(CLINICIAN, TUESDAY);

        assertThat(slots).extracting(TimeSlot::startsAt).doesNotContain(TEN, Instant.parse("2026-12-01T06:30:00Z"))
            .startsWith(Instant.parse("2026-12-01T06:45:00Z"));
        assertThat(service.availableSlots(CLINICIAN, LocalDate.of(2026, 12, 5))).isEmpty();
        assertThat(service.availableSlots(CLINICIAN, TUESDAY.minusDays(1))).isEmpty();
    }

    @Test
    void unknownClinicianHasNoSlots() {
        assertThatThrownBy(() -> service.availableSlots(UUID.randomUUID(), TUESDAY))
            .isInstanceOf(ClinicianNotFoundException.class);
    }

    @Test
    void booksAScheduledFifteenMinuteAppointment() {
        Appointment appointment = book(TEN);

        assertThat(appointment.status()).isEqualTo(AppointmentStatus.SCHEDULED);
        assertThat(appointment.patientId()).isEqualTo(patientId);
        assertThat(appointment.clinicianId()).isEqualTo(CLINICIAN);
        assertThat(appointment.endsAt()).isEqualTo(TEN.plusSeconds(900));
        assertThat(appointments.get(appointment.id())).isEqualTo(appointment);
    }

    @Test
    void pastAndCurrentTimesAreRejected() {
        assertRejected(NOW.minusSeconds(900), NOW, "startsAt", "InPast");
        assertRejected(NOW, NOW.plusSeconds(900), "startsAt", "InPast");
    }

    @Test
    void wrongLengthOrUnalignedSlotsAreRejected() {
        assertRejected(TEN, TEN.plusSeconds(1800), "endsAt", "SlotDuration");
        assertRejected(TEN, TEN, "endsAt", "SlotDuration");
        assertRejected(TEN.plusSeconds(300), TEN.plusSeconds(1200), "startsAt", "SlotAlignment");
    }

    @Test
    void offHoursLunchBreakAndWeekendAreRejected() {
        for (String start : List.of("2026-12-01T05:45:00Z", "2026-12-01T09:00:00Z", "2026-12-01T14:00:00Z",
                "2026-12-05T07:00:00Z")) {
            assertRejected(Instant.parse(start), Instant.parse(start).plusSeconds(900), "startsAt", "OutsideWorkingHours");
        }
    }

    @Test
    void unregisteredPatientAndUnknownClinicianAreRejected() {
        assertThatThrownBy(() -> service.book(UUID.randomUUID(), CLINICIAN, TEN, TEN.plusSeconds(900), RECEPTIONIST))
            .isInstanceOf(PatientNotFoundException.class);
        assertThatThrownBy(() -> service.book(patientId, UUID.randomUUID(), TEN, TEN.plusSeconds(900), RECEPTIONIST))
            .isInstanceOf(ClinicianNotFoundException.class);
        assertThat(appointments.count()).isZero();
    }

    @Test
    void occupiedSlotCannotBeBookedAgainEvenByTheSamePatient() {
        book(TEN);

        assertThatThrownBy(() -> book(TEN)).isInstanceOf(SlotUnavailableException.class);
        assertThat(appointments.count()).isEqualTo(1);
    }

    @Test
    void concurrentBookingsOfOneSlotProduceExactlyOneAppointment() throws Exception {
        int attempts = 8;
        ExecutorService pool = Executors.newFixedThreadPool(attempts);
        CountDownLatch start = new CountDownLatch(1);
        List<Callable<Boolean>> tasks = new ArrayList<>();
        for (int i = 0; i < attempts; i++) {
            tasks.add(() -> {
                start.await();
                try {
                    book(TEN);
                    return true;
                } catch (SlotUnavailableException | PatientAlreadyBookedException taken) {
                    // Yarışan istekler aynı hastaya aittir: doktor slotu veya #305 hasta saati kuralından hangisinin
                    // önce reddettiği zamanlamaya bağlıdır; ikisi de geçerli çakışma sonucudur.
                    return false;
                }
            });
        }
        List<Future<Boolean>> results = tasks.stream().map(pool::submit).toList();
        start.countDown();
        int successes = 0;
        for (Future<Boolean> result : results) {
            successes += result.get() ? 1 : 0;
        }
        pool.shutdown();

        assertThat(successes).isEqualTo(1);
        assertThat(appointments.count()).isEqualTo(1);
    }
}
