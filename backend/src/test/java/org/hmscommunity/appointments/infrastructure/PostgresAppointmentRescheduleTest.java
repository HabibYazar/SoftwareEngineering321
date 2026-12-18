package org.hmscommunity.appointments.infrastructure;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.hmscommunity.testsupport.ApiTestSupport.bearer;
import static org.hmscommunity.testsupport.ApiTestSupport.json;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.sql.SQLException;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import org.hmscommunity.appointments.application.AppointmentRepository;
import org.hmscommunity.appointments.application.AppointmentService;
import org.hmscommunity.appointments.application.AppointmentStateException;
import org.hmscommunity.appointments.application.SlotUnavailableException;
import org.hmscommunity.appointments.domain.TimeSlot;
import org.hmscommunity.common.persistence.PostgresErrors;
import org.hmscommunity.security.StaffRole;
import org.hmscommunity.testsupport.PostgresAppointmentSupport;
import org.hmscommunity.testsupport.RequiresPostgres;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.ResultActions;

/** US-13 (#98): randevu taşıma ve eşzamanlılık, gerçek PostgreSQL ile. */
@RequiresPostgres
class PostgresAppointmentRescheduleTest extends PostgresAppointmentSupport {

    @Autowired AppointmentService service;
    @Autowired AppointmentRepository repository;

    private ResultActions reschedule(UUID id, Instant start, String token) throws Exception {
        return mvc.perform(post("/api/v1/appointments/" + id + "/reschedule")
            .header(HttpHeaders.AUTHORIZATION, bearer(token)).contentType(MediaType.APPLICATION_JSON)
            .content(json(Map.of("startsAt", start.toString(), "endsAt", start.plusSeconds(900).toString()))));
    }

    private Instant startOf(UUID id) {
        return database().admin().sql("SELECT starts_at FROM appointments WHERE id = ?").param(id)
            .query(OffsetDateTime.class).single().toInstant();
    }

    @Test
    void movedAppointmentIsPersistedAuditedAndItsOldSlotIsBookable() throws Exception {
        UUID id = bookViaApi(slot(10, 0));

        reschedule(id, slot(11, 0), receptionistToken).andExpect(status().isOk())
            .andExpect(jsonPath("$.id").value(id.toString()))
            .andExpect(jsonPath("$.startsAt").value(DAY + "T11:00:00+03:00"))
            .andExpect(jsonPath("$.endsAt").value(DAY + "T11:15:00+03:00"))
            .andExpect(jsonPath("$.status").value("SCHEDULED"));

        assertThat(startOf(id)).isEqualTo(slot(11, 0));
        assertThat(auditEventsSinceTestStart("RECORD_UPDATE")).singleElement().satisfies(event -> {
            assertThat(event.entityType()).isEqualTo("APPOINTMENT");
            assertThat(event.entityId()).isEqualTo(id);
            assertThat(event.actorId()).isEqualTo(receptionist.accountId());
            assertThat(event.details().get("changes").has("starts_at")).isTrue();
        });
        bookViaApi(slot(10, 0));
    }

    /** #305: taşıma, hastanın başka doktordaki aktif randevusunun saatine 409 PATIENT_ALREADY_BOOKED ile reddedilir. */
    @Test
    void movingOntoAnotherAppointmentOfThePatientIsRejectedAndTheOriginalStays() throws Exception {
        UUID id = bookViaApi(slot(10, 0));
        service.book(patientId, otherPhysician.staffMemberId(), slot(11, 0), slot(11, 15), receptionist);

        reschedule(id, slot(11, 0), receptionistToken).andExpect(status().isConflict())
            .andExpect(jsonPath("$.code").value("PATIENT_ALREADY_BOOKED"));
        assertThat(startOf(id)).isEqualTo(slot(10, 0));
        // Ön kontrol atlansa bile indeks aynı kodla reddeder.
        org.assertj.core.api.Assertions.assertThatThrownBy(() -> repository.move(id, new TimeSlot(slot(11, 0), slot(11, 15)),
            receptionist)).isInstanceOf(org.hmscommunity.appointments.application.PatientAlreadyBookedException.class);
        assertThat(startOf(id)).isEqualTo(slot(10, 0));
    }

    @Test
    void takenSlotLeavesTheOriginalIntact() throws Exception {
        UUID id = bookViaApi(slot(10, 0));
        bookViaApi(slot(11, 0));

        reschedule(id, slot(11, 0), receptionistToken).andExpect(status().isConflict())
            .andExpect(jsonPath("$.code").value("SLOT_UNAVAILABLE"));

        assertThat(startOf(id)).isEqualTo(slot(10, 0));
        assertThat(activeAppointments(slot(10, 0))).isEqualTo(1);
        assertThat(auditEventsSinceTestStart("RECORD_UPDATE")).isEmpty();
    }

    /** Uygulama ön kontrolü atlansa bile çakışmayı veritabanı indeksi engeller ve özgün randevu kalır. */
    @Test
    void databaseRejectsTheConflictEvenWithoutTheApplicationCheck() throws Exception {
        UUID id = bookViaApi(slot(10, 0));
        bookViaApi(slot(11, 0));

        assertThatThrownBy(() -> repository.move(id, new TimeSlot(slot(11, 0), slot(11, 15)), receptionist))
            .isInstanceOf(SlotUnavailableException.class);
        assertThat(startOf(id)).isEqualTo(slot(10, 0));
    }

    @Test
    void invalidTargetsLeaveTheOriginalIntact() throws Exception {
        UUID id = bookViaApi(slot(10, 0));

        reschedule(id, slot(18, 0), receptionistToken).andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.errors[0].code").value("OutsideWorkingHours"));
        reschedule(id, slot(11, 5), receptionistToken).andExpect(status().isBadRequest());
        reschedule(id, Instant.parse("2020-01-01T08:00:00Z"), receptionistToken).andExpect(status().isBadRequest());
        mvc.perform(post("/api/v1/appointments/" + id + "/reschedule").header(HttpHeaders.AUTHORIZATION, bearer(receptionistToken))
            .contentType(MediaType.APPLICATION_JSON).content("{}")).andExpect(status().isBadRequest());
        reschedule(UUID.randomUUID(), slot(11, 0), receptionistToken).andExpect(status().isNotFound());

        assertThat(startOf(id)).isEqualTo(slot(10, 0));
        String asReceptionist = "SELECT hms_set_context('%s', NULL); ".formatted(receptionist.accountId());
        String move = "UPDATE appointments SET starts_at = '%s', ends_at = '%s'::timestamptz + interval '15 minutes' WHERE id = '%s'";
        assertRejected(asReceptionist + move.formatted(slot(18, 0), slot(18, 0), id), PostgresErrors.OUTSIDE_WORKING_HOURS);
        assertRejected(asReceptionist + move.formatted("2020-01-01T08:00:00Z", "2020-01-01T08:00:00Z", id),
            PostgresErrors.APPOINTMENT_IN_PAST);
    }

    @Test
    void cancelledOrExaminedAppointmentsCannotBeMoved() throws Exception {
        UUID cancelled = bookViaApi(slot(10, 0));
        service.cancel(cancelled, receptionist);
        UUID completed = bookViaApi(slot(10, 15));
        UUID encounter = startEncounter(completed);
        reschedule(completed, slot(11, 0), receptionistToken).andExpect(status().isConflict());
        completeEncounter(completed, encounter);

        for (UUID id : List.of(cancelled, completed)) {
            reschedule(id, slot(11, 0), receptionistToken).andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("APPOINTMENT_STATE_CONFLICT"));
        }
        assertThat(startOf(completed)).isEqualTo(slot(10, 15));
        assertRejected("SELECT hms_set_context('%s', NULL); UPDATE appointments SET starts_at = '%s', ends_at = '%s' WHERE id = '%s'"
            .formatted(receptionist.accountId(), slot(11, 0), slot(11, 15), completed), PostgresErrors.APPOINTMENT_STATE_CONFLICT);
    }

    @Test
    void onlyAuthorizedRolesMayMove() throws Exception {
        UUID id = bookViaApi(slot(10, 0));

        mvc.perform(post("/api/v1/appointments/" + id + "/reschedule")).andExpect(status().isUnauthorized());
        reschedule(id, slot(11, 0), login(physician)).andExpect(status().isForbidden());
        reschedule(id, slot(11, 0), login(StaffRole.NURSE)).andExpect(status().isForbidden());
        assertRejected("SELECT hms_set_context('%s', NULL); UPDATE appointments SET starts_at = '%s', ends_at = '%s' WHERE id = '%s'"
            .formatted(physician.accountId(), slot(11, 0), slot(11, 15), id), PostgresErrors.PERMISSION_DENIED);
        assertThat(startOf(id)).isEqualTo(slot(10, 0));
    }

    /** Farklı randevuların aynı slota taşınması: tam olarak biri başarılı olur, diğerleri eski slotunda kalır. */
    @Test
    void concurrentMovesToOneSlotSucceedExactlyOnce() throws Exception {
        List<UUID> ids = new ArrayList<>();
        for (int i = 0; i < 8; i++) {
            ids.add(bookViaApi(slot(9, 0).plusSeconds(900L * i)));
        }

        int successes = race(ids.stream().<Callable<?>>map(id -> () ->
            service.reschedule(id, slot(15, 0), slot(15, 15), receptionist)).toList());

        assertThat(successes).isEqualTo(1);
        assertThat(activeAppointments(slot(15, 0))).isEqualTo(1);
        long unmoved = 0;
        for (int i = 0; i < ids.size(); i++) {
            unmoved += startOf(ids.get(i)).equals(slot(9, 0).plusSeconds(900L * i)) ? 1 : 0;
        }
        assertThat(unmoved).isEqualTo(7);
    }

    /** Aynı slota eşzamanlı yeni randevu ve taşıma: slotta en fazla bir etkin randevu olur. */
    @Test
    void concurrentBookingAndMoveNeverShareASlot() throws Exception {
        UUID id = bookViaApi(slot(10, 0));
        List<Callable<?>> tasks = new ArrayList<>();
        for (int i = 0; i < 4; i++) {
            tasks.add(() -> service.book(patientId, physician.staffMemberId(), slot(15, 0), slot(15, 15), receptionist));
        }
        tasks.add(() -> service.reschedule(id, slot(15, 0), slot(15, 15), receptionist));

        assertThat(race(tasks)).isEqualTo(1);
        assertThat(activeAppointments(slot(15, 0))).isEqualTo(1);
    }

    /** Aynı randevuyu eşzamanlı iptal ve taşıma: satır kilidi sıraya koyar, iptal edilen randevu taşınamaz. */
    @Test
    void concurrentCancelAndMoveNeverMoveACancelledAppointment() throws Exception {
        UUID id = bookViaApi(slot(10, 0));

        race(List.of(() -> service.cancel(id, receptionist),
            () -> service.reschedule(id, slot(11, 0), slot(11, 15), receptionist)));

        assertThat(statusOf(id)).isEqualTo("CANCELLED");
        assertThat(activeAppointments(slot(10, 0)) + activeAppointments(slot(11, 0))).isZero();
        bookViaApi(slot(10, 0));
        bookViaApi(slot(11, 0));
    }

    /** Görevleri aynı anda başlatır; yalnızca beklenen çakışma hatalarını başarısız sayar, diğerlerini fırlatır. */
    private static int race(List<Callable<?>> tasks) throws Exception {
        ExecutorService pool = Executors.newFixedThreadPool(tasks.size());
        CountDownLatch start = new CountDownLatch(1);
        List<Future<Boolean>> results = tasks.stream().map(task -> pool.submit(() -> {
            start.await();
            try {
                task.call();
                return true;
            } catch (SlotUnavailableException | AppointmentStateException
                     | org.hmscommunity.appointments.application.PatientAlreadyBookedException conflict) {
                // Yarışan randevular aynı hastaya aittir: hangi kısmi indeksin (doktor slotu veya #305 hasta saati)
                // önce reddettiği zamanlamaya bağlıdır; ikisi de geçerli çakışma sonucudur.
                return false;
            }
        })).toList();
        start.countDown();
        int successes = 0;
        for (Future<Boolean> result : results) {
            successes += result.get() ? 1 : 0;
        }
        pool.shutdown();
        return successes;
    }

    private static void assertRejected(String statements, String state) {
        assertThatThrownBy(() -> inTransaction(statements)).isInstanceOfSatisfying(SQLException.class, failure ->
            assertThat(failure.getSQLState()).as(failure.getMessage()).isEqualTo(state));
    }
}
