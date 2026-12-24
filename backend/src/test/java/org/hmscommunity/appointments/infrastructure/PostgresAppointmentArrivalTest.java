package org.hmscommunity.appointments.infrastructure;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hmscommunity.testsupport.ApiTestSupport.bearer;
import static org.hmscommunity.testsupport.ApiTestSupport.json;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.time.LocalDate;
import java.time.LocalTime;
import java.util.Map;
import java.util.UUID;
import org.hmscommunity.security.StaffRole;
import org.hmscommunity.testsupport.PostgresAppointmentSupport;
import org.hmscommunity.testsupport.RequiresPostgres;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.ResultActions;

/** US-16 (#112, #361): arrival and No-Show against real PostgreSQL (V27, V29). */
@RequiresPostgres
class PostgresAppointmentArrivalTest extends PostgresAppointmentSupport {

    private ResultActions action(UUID appointmentId, String operation, String token) throws Exception {
        return mvc.perform(post("/api/v1/appointments/" + appointmentId + "/" + operation).header(HttpHeaders.AUTHORIZATION, bearer(token)));
    }

    /** An appointment today at 00:00 hospital time: always in the past and always today. */
    private UUID pastAppointmentToday() throws Exception {
        UUID id = bookViaApi(slot(9, 0));
        moveAppointment(id, LocalDate.now(ZONE), LocalTime.MIDNIGHT);
        return id;
    }

    @Test
    void noShowIsRejectedBeforeTheStartTimeAndTheLatePatientIsCheckedInTheSameDay() throws Exception {
        UUID future = bookViaApi(slot(9, 15));
        action(future, "no-show", receptionistToken).andExpect(status().isConflict())
            .andExpect(jsonPath("$.code").value("APPOINTMENT_STATE_CONFLICT"));
        assertThat(statusOf(future)).isEqualTo("SCHEDULED");

        UUID past = pastAppointmentToday();
        markAuditStart();
        action(past, "no-show", receptionistToken).andExpect(status().isOk()).andExpect(jsonPath("$.status").value("NO_SHOW"));
        assertThat(auditEventsSinceTestStart("RECORD_UPDATE")).anySatisfy(row ->
            assertThat(row.details().toString()).contains("NO_SHOW"));

        // A No-Show can't be cancelled, moved or examined; the arrival comes first.
        action(past, "cancel", receptionistToken).andExpect(status().isConflict());
        mvc.perform(post("/api/v1/encounters").header(HttpHeaders.AUTHORIZATION, bearer(login(physician)))
                .contentType(MediaType.APPLICATION_JSON).content(json(Map.of("appointmentId", past.toString()))))
            .andExpect(status().isConflict());

        action(past, "check-in", receptionistToken).andExpect(status().isOk()).andExpect(jsonPath("$.status").value("WAITING"));
        action(past, "no-show", receptionistToken).andExpect(status().isConflict());
        assertThat(statusOf(past)).isEqualTo("WAITING");
    }

    @Test
    void aWaitingPatientIsExamined() throws Exception {
        UUID past = pastAppointmentToday();
        action(past, "check-in", receptionistToken).andExpect(status().isOk());
        mvc.perform(post("/api/v1/encounters").header(HttpHeaders.AUTHORIZATION, bearer(login(physician)))
                .contentType(MediaType.APPLICATION_JSON).content(json(Map.of("appointmentId", past.toString()))))
            .andExpect(status().isCreated());
        assertThat(statusOf(past)).isEqualTo("IN_EXAMINATION");
    }

    @Test
    void checkInIsOnlyForTheDayOfTheAppointment() throws Exception {
        UUID later = bookViaApi(slot(9, 30));
        action(later, "check-in", receptionistToken).andExpect(status().isConflict())
            .andExpect(jsonPath("$.code").value("APPOINTMENT_STATE_CONFLICT"));
        assertThat(statusOf(later)).isEqualTo("SCHEDULED");
    }

    @Test
    void onlyRolesWithTheCheckInPermissionMayRecordArrivalOrAbsence() throws Exception {
        UUID past = pastAppointmentToday();
        for (StaffRole role : new StaffRole[] {StaffRole.NURSE, StaffRole.PHYSICIAN, StaffRole.LAB_TECHNICIAN}) {
            action(past, "no-show", login(role)).andExpect(status().isForbidden());
            action(past, "check-in", login(role)).andExpect(status().isForbidden());
        }
        assertThat(statusOf(past)).isEqualTo("SCHEDULED");
        action(past, "no-show", login(StaffRole.ADMINISTRATOR)).andExpect(status().isOk());
    }

    @Test
    void theDashboardCountsWaitingAndNoShowSeparately() throws Exception {
        UUID noShow = pastAppointmentToday();
        action(noShow, "no-show", receptionistToken).andExpect(status().isOk());
        UUID waiting = bookViaApi(slot(10, 0));
        moveAppointment(waiting, LocalDate.now(ZONE), LocalTime.of(0, 15));
        action(waiting, "check-in", receptionistToken).andExpect(status().isOk());

        String today = LocalDate.now(ZONE).toString();
        String admin = login(StaffRole.ADMINISTRATOR);
        String body = mvc.perform(get("/api/v1/dashboard").param("from", today).param("to", today)
                .header(HttpHeaders.AUTHORIZATION, bearer(admin)))
            .andExpect(status().isOk())
            .andReturn().getResponse().getContentAsString();
        com.fasterxml.jackson.databind.JsonNode totals = new com.fasterxml.jackson.databind.ObjectMapper().readTree(body)
            .path("appointments").path("today");
        assertThat(totals.path("noShow").asInt()).isGreaterThanOrEqualTo(1);
        assertThat(totals.path("waiting").asInt()).isGreaterThanOrEqualTo(1);
        assertThat(totals.path("total").asInt()).isEqualTo(totals.path("scheduled").asInt() + totals.path("waiting").asInt()
            + totals.path("inExamination").asInt() + totals.path("completed").asInt() + totals.path("cancelled").asInt()
            + totals.path("noShow").asInt());
    }
}
