package org.hmscommunity.appointments.infrastructure;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.hmscommunity.testsupport.ApiTestSupport.bearer;
import static org.hmscommunity.testsupport.ApiTestSupport.json;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.time.Instant;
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
import org.hmscommunity.appointments.application.PatientAlreadyBookedException;
import org.hmscommunity.appointments.application.SlotUnavailableException;
import org.hmscommunity.appointments.domain.Appointment;
import org.hmscommunity.appointments.domain.TimeSlot;
import org.hmscommunity.common.persistence.PostgresErrors;
import org.hmscommunity.patients.application.PatientService;
import org.hmscommunity.security.StaffRole;
import org.hmscommunity.testsupport.PostgresAppointmentSupport;
import org.hmscommunity.testsupport.RequiresPostgres;
import org.hmscommunity.testsupport.SyntheticPatients;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.dao.DataAccessException;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;

/** US-11 (#185): randevu oluşturma ve çakışma güvenliği, gerçek PostgreSQL ile. */
@RequiresPostgres
class PostgresAppointmentBookingTest extends PostgresAppointmentSupport {

    @Autowired AppointmentService service;
    @Autowired AppointmentRepository repository;
    @Autowired PatientService patientRegistration;

    @Test
    void bookingIsPersistedAndAuditedOnceWithActorAndSession() throws Exception {
        UUID id = bookViaApi(slot(10, 0));

        Map<String, Object> row = database().admin().sql("""
                SELECT patient_id, physician_id, status, ends_at - starts_at = interval '15 minutes' AS quarter
                FROM appointments WHERE id = ?""").param(id).query().singleRow();
        assertThat(row).containsEntry("patient_id", patientId).containsEntry("physician_id", physician.staffMemberId())
            .containsEntry("status", "SCHEDULED").containsEntry("quarter", true);
        assertThat(auditEventsSinceTestStart("RECORD_CREATE").stream()
            .filter(event -> event.entityType().equals("APPOINTMENT")).toList()).singleElement().satisfies(event -> {
                assertThat(event.entityId()).isEqualTo(id);
                assertThat(event.actorId()).isEqualTo(receptionist.accountId());
                assertThat(event.sessionId()).isEqualTo(receptionist.sessionId());
            });
    }

    @Test
    void availableSlotsReflectWorkingHoursAndBookings() throws Exception {
        bookViaApi(slot(9, 0));

        mvc.perform(get("/api/v1/appointments/available-slots").param("clinicianId", physician.staffMemberId().toString())
                .param("date", DAY.toString()).header(HttpHeaders.AUTHORIZATION, bearer(receptionistToken)))
            .andExpect(status().isOk())
            // 09:00-17:00 arası 32 slot, biri dolu.
            .andExpect(jsonPath("$.length()").value(31))
            .andExpect(jsonPath("$[0].startsAt").value(DAY + "T09:15:00+03:00"));
    }

    @Test
    void duplicateBookingIsRejectedWith409() throws Exception {
        bookViaApi(slot(10, 0));

        mvc.perform(post("/api/v1/appointments").header(HttpHeaders.AUTHORIZATION, bearer(receptionistToken))
                .contentType(MediaType.APPLICATION_JSON).content(json(body(slot(10, 0)))))
            .andExpect(status().isConflict())
            .andExpect(jsonPath("$.code").value("SLOT_UNAVAILABLE"));
        assertThat(activeAppointments(slot(10, 0))).isEqualTo(1);
    }

    @Test
    void concurrentBookingsOfOneSlotCreateExactlyOneRowAndOneAuditEvent() throws Exception {
        int attempts = 12;
        ExecutorService pool = Executors.newFixedThreadPool(attempts);
        CountDownLatch start = new CountDownLatch(1);
        List<Callable<Boolean>> tasks = new ArrayList<>();
        for (int i = 0; i < attempts; i++) {
            tasks.add(() -> {
                start.await();
                try {
                    service.book(patientId, physician.staffMemberId(), slot(11, 0), slot(11, 15), receptionist);
                    return true;
                } catch (SlotUnavailableException | PatientAlreadyBookedException taken) {
                    // Aynı hastanın istekleri yarışır: hangi kısmi indeksin (doktor slotu veya #305 hasta saati) önce
                    // reddettiği zamanlamaya bağlıdır; ikisi de geçerli çakışma sonucudur.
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
        assertThat(activeAppointments(slot(11, 0))).isEqualTo(1);
        assertThat(auditEventsSinceTestStart("RECORD_CREATE").stream()
            .filter(event -> event.entityType().equals("APPOINTMENT"))).hasSize(1);
    }

    /** Uygulama ön kontrolü atlansa bile (adaptör doğrudan çağrılır) indeks ikinci kaydı reddeder. */
    @Test
    void databaseIndexRejectsTheSecondBookingWithoutThePreCheck() {
        insertDirectly(slot(12, 0));

        assertThatThrownBy(() -> insertDirectly(slot(12, 0))).isInstanceOf(SlotUnavailableException.class);
    }

    @Test
    void sameSlotOfAnotherPhysicianIsIndependent() throws Exception {
        bookViaApi(slot(10, 0));
        UUID otherPatient = patientRegistration.register(SyntheticPatients.uniqueNationalId(),
            SyntheticPatients.mildDetails(), receptionist).id();

        service.book(otherPatient, otherPhysician.staffMemberId(), slot(10, 0), slot(10, 15), receptionist);

        assertThat(activeAppointments(slot(10, 0))).isEqualTo(1);
    }

    /** V17 (#305): aynı hasta aynı başlangıç saatinde, başka doktorla da olsa, ikinci aktif randevu alamaz. */
    @Test
    void samePatientCannotHoldTwoActiveAppointmentsAtOneTime() throws Exception {
        bookViaApi(slot(10, 0));
        Map<String, Object> withOtherPhysician = body(slot(10, 0));
        withOtherPhysician.put("clinicianId", otherPhysician.staffMemberId().toString());

        mvc.perform(post("/api/v1/appointments").header(HttpHeaders.AUTHORIZATION, bearer(receptionistToken))
                .contentType(MediaType.APPLICATION_JSON).content(json(withOtherPhysician)))
            .andExpect(status().isConflict())
            .andExpect(jsonPath("$.code").value("PATIENT_ALREADY_BOOKED"))
            .andExpect(jsonPath("$.detail").value("The patient already has an appointment at this time."));
        assertThatThrownBy(() -> service.book(patientId, otherPhysician.staffMemberId(), slot(10, 0), slot(10, 15),
            receptionist)).isInstanceOf(PatientAlreadyBookedException.class);
        // Ön kontrol atlansa bile veritabanı indeksi aynı kodla reddedilir (eşzamanlı iki istekteki ikinci).
        assertThatThrownBy(() -> repository.insert(Appointment.schedule(UUID.randomUUID(), patientId,
                otherPhysician.staffMemberId(), new TimeSlot(slot(10, 0), slot(10, 15))), receptionist))
            .isInstanceOf(PatientAlreadyBookedException.class);
        // Doktorun kendi dolu slotu ayrı kodla kalır.
        Map<String, Object> samePhysician = body(slot(10, 0));
        mvc.perform(post("/api/v1/appointments").header(HttpHeaders.AUTHORIZATION, bearer(receptionistToken))
                .contentType(MediaType.APPLICATION_JSON).content(json(samePhysician)))
            .andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("SLOT_UNAVAILABLE"));
    }

    /** #305: iptal edilen randevu saati tutmaz; aynı hastaya başka doktordan aynı saat verilebilir. */
    @Test
    void cancelledAppointmentDoesNotBlockThePatientsTime() throws Exception {
        UUID first = bookViaApi(slot(10, 0));
        service.cancel(first, receptionist);

        assertThat(service.book(patientId, otherPhysician.staffMemberId(), slot(10, 0), slot(10, 15), receptionist)
            .clinicianId()).isEqualTo(otherPhysician.staffMemberId());
    }

    /** #305: aynı hastaya aynı saat için iki farklı doktordan eşzamanlı istek: tam olarak biri başarılı olur. */
    @Test
    void concurrentBookingsOfOnePatientAtOneTimeSucceedOnce() throws Exception {
        java.util.concurrent.ExecutorService pool = Executors.newFixedThreadPool(2);
        CountDownLatch start = new CountDownLatch(1);
        List<Future<String>> results = new ArrayList<>();
        for (UUID clinician : List.of(physician.staffMemberId(), otherPhysician.staffMemberId())) {
            results.add(pool.submit(() -> {
                start.await();
                try {
                    service.book(patientId, clinician, slot(11, 0), slot(11, 15), receptionist);
                    return "BOOKED";
                } catch (PatientAlreadyBookedException conflict) {
                    return conflict.code();
                }
            }));
        }
        start.countDown();
        List<String> outcomes = new ArrayList<>();
        for (Future<String> result : results) {
            outcomes.add(result.get());
        }
        pool.shutdown();

        assertThat(outcomes).containsExactlyInAnyOrder("BOOKED", "PATIENT_ALREADY_BOOKED");
    }

    @Test
    void databaseBackstopsRejectPastOffHoursUnalignedAndLongSlots() {
        assertSqlState(() -> insertDirectly(Instant.parse("2020-01-06T07:00:00Z")), PostgresErrors.APPOINTMENT_IN_PAST);
        assertSqlState(() -> insertDirectly(slot(18, 0)), PostgresErrors.OUTSIDE_WORKING_HOURS);
        assertSqlState(() -> insertDirectly(slot(10, 5)), "23514");
        assertSqlState(() -> repository.insert(new Appointment(UUID.randomUUID(), patientId, physician.staffMemberId(),
            slot(10, 0), slot(10, 30), org.hmscommunity.appointments.domain.AppointmentStatus.SCHEDULED), receptionist), "23514");
    }

    @Test
    void databaseRejectsUnregisteredPatientsAndNonPhysicians() {
        assertSqlState(() -> repository.insert(Appointment.schedule(UUID.randomUUID(), UUID.randomUUID(),
            physician.staffMemberId(), TimeSlot.startingAt(slot(10, 0))), receptionist), PostgresErrors.FOREIGN_KEY_VIOLATION);
        UUID nurseStaffId = database().admin().sql("SELECT staff_member_id FROM user_accounts WHERE id = ?")
            .param(database().accountId(StaffRole.NURSE)).query(UUID.class).single();
        assertThatThrownBy(() -> repository.insert(Appointment.schedule(UUID.randomUUID(), patientId, nurseStaffId,
            TimeSlot.startingAt(slot(10, 0))), receptionist))
            .isInstanceOf(org.hmscommunity.appointments.application.ClinicianNotFoundException.class);
    }

    /** HTTP katmanı atlansa bile izni olmayan rol veritabanında reddedilir. */
    @Test
    void databaseRejectsBookingsByRolesWithoutThePermission() throws Exception {
        var nurse = signedIn(StaffRole.NURSE);

        assertSqlState(() -> repository.insert(Appointment.schedule(UUID.randomUUID(), patientId, physician.staffMemberId(),
            TimeSlot.startingAt(slot(10, 0))), nurse), PostgresErrors.PERMISSION_DENIED);
        assertThat(activeAppointments(slot(10, 0))).isZero();
    }

    @Test
    void applicationRoleCannotDeleteAppointmentsOrChangeWorkingHours() throws Exception {
        UUID id = bookViaApi(slot(10, 0));

        assertSqlState(() -> applicationJdbc.sql("DELETE FROM appointments WHERE id = ?").param(id).update(), "42501");
        // V14 backend rolüne çalışma saatleri için yazma yetkisi verir; satır düzeyindeki hms_guard yine de
        // aktör bağlamı ve DEPARTMENT_MANAGE ister, bu yüzden bağlamsız silme reddedilir.
        assertSqlState(() -> applicationJdbc.sql("DELETE FROM physician_working_hours").update(), "HA401");
    }

    /** US-08/Data kuralı korunur: yönetici hastayı gerekçeyle tamamen silebilir, randevuları da silinir. */
    @Test
    void completePatientDeletionStillWorksAndRemovesAppointments() throws Exception {
        UUID id = bookViaApi(slot(10, 0));

        database().asAdministrator("PERFORM patient_delete(?, ?)", patientId, "Sentetik test silme nedeni");

        assertThat(database().admin().sql("SELECT count(*) FROM appointments WHERE id = ?").param(id)
            .query(Long.class).single()).isZero();
        assertThat(auditEventsSinceTestStart("RECORD_DELETE")).extracting(AuditRow::entityType)
            .contains("PATIENT", "APPOINTMENT");
    }

    private void insertDirectly(Instant start) {
        repository.insert(Appointment.schedule(UUID.randomUUID(), patientId, physician.staffMemberId(),
            TimeSlot.startingAt(start)), receptionist);
    }

    private static void assertSqlState(org.assertj.core.api.ThrowableAssert.ThrowingCallable call, String state) {
        assertThatThrownBy(call).isInstanceOfSatisfying(DataAccessException.class, failure ->
            assertThat(PostgresErrors.hasSqlState(failure, state)).as("%s", failure.getMessage()).isTrue());
    }
}
