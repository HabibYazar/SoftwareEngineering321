package org.hmscommunity.appointments.infrastructure;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.hmscommunity.testsupport.ApiTestSupport.bearer;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import org.hmscommunity.appointments.application.AppointmentService;
import org.hmscommunity.appointments.application.AppointmentStateException;
import org.hmscommunity.common.persistence.PostgresErrors;
import org.hmscommunity.security.StaffRole;
import org.hmscommunity.testsupport.PostgresAppointmentSupport;
import org.hmscommunity.testsupport.RequiresPostgres;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.dao.DataAccessException;
import org.springframework.http.HttpHeaders;
import org.springframework.test.web.servlet.ResultActions;

/** US-12 (#176): randevu iptali, gerçek PostgreSQL ile. */
@RequiresPostgres
class PostgresAppointmentCancellationTest extends PostgresAppointmentSupport {

    @Autowired AppointmentService service;

    private ResultActions cancel(UUID id, String token) throws Exception {
        return mvc.perform(post("/api/v1/appointments/" + id + "/cancel").header(HttpHeaders.AUTHORIZATION, bearer(token)));
    }

    @Test
    void cancelledSlotIsBookableAgainAndTheCancellationIsAudited() throws Exception {
        UUID id = bookViaApi(slot(10, 0));

        cancel(id, receptionistToken).andExpect(status().isOk())
            .andExpect(jsonPath("$.status").value("CANCELLED"))
            .andExpect(jsonPath("$.startsAt").value(DAY + "T10:00:00+03:00"));

        UUID rebooked = bookViaApi(slot(10, 0));
        assertThat(statusOf(id)).isEqualTo("CANCELLED");
        assertThat(statusOf(rebooked)).isEqualTo("SCHEDULED");
        assertThat(auditEventsSinceTestStart("RECORD_CANCEL")).singleElement().satisfies(event -> {
            assertThat(event.entityType()).isEqualTo("APPOINTMENT");
            assertThat(event.entityId()).isEqualTo(id);
            assertThat(event.actorId()).isEqualTo(receptionist.accountId());
            assertThat(event.details().get("changes").get("status").toString()).isEqualTo("[\"SCHEDULED\",\"CANCELLED\"]");
        });
    }

    @Test
    void completedAppointmentCannotBeCancelled() throws Exception {
        UUID id = bookViaApi(slot(10, 0));
        UUID encounter = startEncounter(id);
        cancel(id, receptionistToken).andExpect(status().isConflict());
        completeEncounter(id, encounter);

        cancel(id, receptionistToken).andExpect(status().isConflict())
            .andExpect(jsonPath("$.code").value("APPOINTMENT_STATE_CONFLICT"));

        assertThat(statusOf(id)).isEqualTo("COMPLETED");
        assertThat(auditEventsSinceTestStart("RECORD_CANCEL")).isEmpty();
        // Uygulama kontrolü atlansa bile veritabanı durum kuralı reddeder.
        assertThatThrownBy(() -> database().asAdministrator("UPDATE appointments SET status = 'CANCELLED' WHERE id = ?", id))
            .isInstanceOfSatisfying(DataAccessException.class, failure ->
                assertThat(PostgresErrors.hasSqlState(failure, PostgresErrors.APPOINTMENT_STATE_CONFLICT)).isTrue());
    }

    @Test
    void cancellingTwiceOrAnUnknownAppointmentIsRejected() throws Exception {
        UUID id = bookViaApi(slot(10, 0));
        cancel(id, receptionistToken).andExpect(status().isOk());

        cancel(id, receptionistToken).andExpect(status().isConflict());
        cancel(UUID.randomUUID(), receptionistToken).andExpect(status().isNotFound())
            .andExpect(jsonPath("$.code").value("APPOINTMENT_NOT_FOUND"));
    }

    @Test
    void concurrentCancellationsSucceedOnceAndAuditOnce() throws Exception {
        UUID id = bookViaApi(slot(10, 0));
        ExecutorService pool = Executors.newFixedThreadPool(4);
        CountDownLatch start = new CountDownLatch(1);
        Callable<Boolean> task = () -> {
            start.await();
            try {
                service.cancel(id, receptionist);
                return true;
            } catch (AppointmentStateException alreadyCancelled) {
                return false;
            }
        };
        java.util.List<Future<Boolean>> results = java.util.stream.Stream.generate(() -> pool.submit(task)).limit(4).toList();
        start.countDown();
        int successes = 0;
        for (Future<Boolean> result : results) {
            successes += result.get() ? 1 : 0;
        }
        pool.shutdown();

        assertThat(successes).isEqualTo(1);
        assertThat(auditEventsSinceTestStart("RECORD_CANCEL")).hasSize(1);
    }

    @Test
    void onlyAuthorizedRolesMayCancel() throws Exception {
        UUID id = bookViaApi(slot(10, 0));

        mvc.perform(post("/api/v1/appointments/" + id + "/cancel")).andExpect(status().isUnauthorized());
        cancel(id, login(physician)).andExpect(status().isForbidden());
        cancel(id, login(StaffRole.NURSE)).andExpect(status().isForbidden());
        assertThat(statusOf(id)).isEqualTo("SCHEDULED");
    }

    /** Durum geçişini yalnızca randevunun doktoru yapabilir; hasta ve doktor sonradan değiştirilemez. */
    @Test
    void databaseProtectsStatusTransitionsAndIdentity() throws Exception {
        UUID id = bookViaApi(slot(10, 0));

        assertRejected("SELECT hms_set_context('%s', NULL); UPDATE appointments SET status = 'IN_EXAMINATION' WHERE id = '%s'"
            .formatted(otherPhysician.accountId(), id), PostgresErrors.NOT_ASSIGNED_PHYSICIAN);
        assertRejected("SELECT hms_set_context('%s', NULL); UPDATE appointments SET status = 'COMPLETED' WHERE id = '%s'"
            .formatted(physician.accountId(), id), PostgresErrors.APPOINTMENT_STATE_CONFLICT);
        assertRejected("SELECT hms_set_context('%s', NULL); UPDATE appointments SET physician_id = '%s' WHERE id = '%s'"
            .formatted(receptionist.accountId(), otherPhysician.staffMemberId(), id), PostgresErrors.APPOINTMENT_STATE_CONFLICT);
        assertRejected("UPDATE appointments SET status = 'CANCELLED' WHERE id = '" + id + "'", "HA401");
        assertThat(statusOf(id)).isEqualTo("SCHEDULED");
    }

    private void assertRejected(String statements, String state) {
        assertThatThrownBy(() -> inTransaction(statements)).isInstanceOfSatisfying(java.sql.SQLException.class, failure ->
            assertThat(failure.getSQLState()).as(failure.getMessage()).isEqualTo(state));
    }
}
