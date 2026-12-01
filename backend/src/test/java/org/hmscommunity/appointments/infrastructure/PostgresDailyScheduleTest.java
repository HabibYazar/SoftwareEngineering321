package org.hmscommunity.appointments.infrastructure;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hmscommunity.testsupport.ApiTestSupport.bearer;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.util.UUID;
import org.hmscommunity.appointments.application.AppointmentService;
import org.hmscommunity.security.StaffRole;
import org.hmscommunity.testsupport.PostgresAppointmentSupport;
import org.hmscommunity.testsupport.RequiresPostgres;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpHeaders;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

/** US-14 (#103): hekimin günlük programı, gerçek PostgreSQL ve gerçek oturumlarla. */
@RequiresPostgres
class PostgresDailyScheduleTest extends PostgresAppointmentSupport {

    @Autowired AppointmentService service;

    private static MockHttpServletRequestBuilder schedule(String token) {
        return get("/api/v1/appointments").header(HttpHeaders.AUTHORIZATION, bearer(token));
    }

    @Test
    void physicianSeesOnlyOwnAppointmentsInTimeOrder() throws Exception {
        UUID late = bookViaApi(slot(15, 0));
        UUID early = bookViaApi(slot(9, 30));
        service.book(patientId, otherPhysician.staffMemberId(), slot(10, 0), slot(10, 15), receptionist);
        service.cancel(late, receptionist);

        mvc.perform(schedule(login(physician)).param("date", DAY.toString()))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.length()").value(2))
            .andExpect(jsonPath("$[0].id").value(early.toString()))
            .andExpect(jsonPath("$[0].startsAt").value(DAY + "T09:30:00+03:00"))
            .andExpect(jsonPath("$[0].patientName").value("Deneme Hastaoğlu"))
            .andExpect(jsonPath("$[0].patientId").value(patientId.toString()))
            .andExpect(jsonPath("$[0].status").value("SCHEDULED"))
            .andExpect(jsonPath("$[1].id").value(late.toString()))
            .andExpect(jsonPath("$[1].status").value("CANCELLED"));
    }

    @Test
    void anotherPhysiciansScheduleIsForbiddenAndDisclosesNothing() throws Exception {
        bookViaApi(slot(9, 30));

        String body = mvc.perform(schedule(login(otherPhysician)).param("date", DAY.toString())
                .param("clinicianId", physician.staffMemberId().toString()))
            .andExpect(status().isForbidden())
            .andExpect(jsonPath("$.code").value("ACCESS_DENIED"))
            .andReturn().getResponse().getContentAsString();

        assertThat(body).doesNotContain("Deneme").doesNotContain(patientId.toString());
        mvc.perform(schedule(login(otherPhysician)).param("date", DAY.toString()))
            .andExpect(status().isOk()).andExpect(content().json("[]"));
        assertThat(auditEventsSinceTestStart("RECORD_VIEW")).isEmpty();
    }

    @Test
    void ownScheduleIsAuditedWithActorAndSession() throws Exception {
        bookViaApi(slot(9, 30));
        String token = login(physician);
        UUID session = accessTokens.resolve(token).orElseThrow().sessionId();

        mvc.perform(schedule(token).param("date", DAY.toString())
            .param("clinicianId", physician.staffMemberId().toString())).andExpect(status().isOk());

        assertThat(auditEventsSinceTestStart("RECORD_VIEW")).singleElement().satisfies(event -> {
            assertThat(event.entityId()).isEqualTo(patientId);
            assertThat(event.actorId()).isEqualTo(physician.accountId());
            assertThat(event.sessionId()).isEqualTo(session);
            assertThat(event.details().get("accessChannel").asText()).isEqualTo("SCHEDULE");
        });
    }

    @Test
    void todayIsTheDefaultDateAndOtherRolesAreDenied() throws Exception {
        mvc.perform(schedule(login(physician))).andExpect(status().isOk()).andExpect(content().json("[]"));
        mvc.perform(get("/api/v1/appointments")).andExpect(status().isUnauthorized());
        for (StaffRole role : new StaffRole[] {StaffRole.NURSE, StaffRole.PATIENT_CARE_ASSISTANT,
                StaffRole.LAB_TECHNICIAN, StaffRole.CLEANING_STAFF}) {
            mvc.perform(schedule(login(role))).andExpect(status().isForbidden());
        }
    }

    @Test
    void receptionistChoosesThePhysicianToCancelOrReschedule() throws Exception {
        UUID id = bookViaApi(slot(9, 30));

        mvc.perform(schedule(receptionistToken).param("clinicianId", physician.staffMemberId().toString())
                .param("date", DAY.toString()))
            .andExpect(status().isOk()).andExpect(jsonPath("$[0].id").value(id.toString()));
        mvc.perform(schedule(receptionistToken)).andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.errors[0].field").value("clinicianId"));
        mvc.perform(schedule(receptionistToken).param("clinicianId", physician.staffMemberId().toString())
                .param("date", "01.12.2026"))
            .andExpect(status().isBadRequest());
    }

    /** Rolü değişen veya devre dışı bırakılan hekim programa erişimini hemen kaybeder. */
    @Test
    void deactivatedPhysicianLosesAccessImmediately() throws Exception {
        String token = login(physician);
        mvc.perform(schedule(token)).andExpect(status().isOk());

        database().asAdministrator("UPDATE user_accounts SET status = 'DEACTIVATED' WHERE id = ?", physician.accountId());

        mvc.perform(schedule(token)).andExpect(status().isUnauthorized());
    }
}
