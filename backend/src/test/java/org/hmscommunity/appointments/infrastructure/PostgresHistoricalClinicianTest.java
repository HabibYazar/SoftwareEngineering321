package org.hmscommunity.appointments.infrastructure;

import static org.hamcrest.Matchers.hasItem;
import static org.hamcrest.Matchers.not;
import static org.hmscommunity.testsupport.ApiTestSupport.bearer;
import static org.hmscommunity.testsupport.ApiTestSupport.json;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.util.UUID;
import org.hmscommunity.security.StaffRole;
import org.hmscommunity.testsupport.PostgresAppointmentSupport;
import org.hmscommunity.testsupport.RequiresPostgres;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

/**
 * US-05 regression, real PostgreSQL: deactivating a doctor must not make the doctor's existing appointments
 * inaccessible, and must not make the doctor bookable again.
 */
@RequiresPostgres
class PostgresHistoricalClinicianTest extends PostgresAppointmentSupport {

    private static MockHttpServletRequestBuilder as(String token, MockHttpServletRequestBuilder request) {
        return request.header(HttpHeaders.AUTHORIZATION, bearer(token));
    }

    private void deactivate(UUID accountId) {
        database().asAdministrator("UPDATE user_accounts SET status = 'DEACTIVATED' WHERE id = ?", accountId);
    }

    @Test
    void deactivatedDoctorsAppointmentsStayVisibleAndCancellableButNoNewBookingIsPossible() throws Exception {
        UUID appointment = bookViaApi(slot(10, 0));
        String doctor = physician.staffMemberId().toString();
        deactivate(physician.accountId());

        // The doctor leaves the bookable directory ...
        mvc.perform(as(receptionistToken, get("/api/v1/appointments/slots")).param("clinicianId", doctor)
                .param("date", DAY.toString()))
            .andExpect(status().isNotFound()).andExpect(jsonPath("$.code").value("CLINICIAN_NOT_FOUND"));
        mvc.perform(as(receptionistToken, post("/api/v1/appointments")).contentType(MediaType.APPLICATION_JSON)
                .content(json(body(slot(11, 0)))))
            .andExpect(status().isNotFound()).andExpect(jsonPath("$.code").value("CLINICIAN_NOT_FOUND"));

        // ... but stays in the historical lookup, and the existing appointment stays reachable.
        mvc.perform(as(receptionistToken, get("/api/v1/appointments/history-clinicians")))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$[*].id", hasItem(doctor)))
            .andExpect(jsonPath("$[?(@.id == '" + doctor + "')].displayName").isNotEmpty());
        mvc.perform(as(receptionistToken, get("/api/v1/appointments")).param("clinicianId", doctor)
                .param("date", DAY.toString()))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$[0].id").value(appointment.toString()))
            .andExpect(jsonPath("$[0].status").value("SCHEDULED"));

        mvc.perform(as(receptionistToken, post("/api/v1/appointments/" + appointment + "/cancel")))
            .andExpect(status().isOk()).andExpect(jsonPath("$.status").value("CANCELLED"));
        mvc.perform(as(receptionistToken, get("/api/v1/appointments")).param("clinicianId", doctor)
                .param("date", DAY.toString()))
            .andExpect(status().isOk()).andExpect(jsonPath("$[0].status").value("CANCELLED"));
    }

    /** FR-12.8: hesabı kapatılan, rolü değişen veya departmanı kaldırılan doktor işaretlenir; geçmişi listede kalır. */
    @Test
    void doctorsWhoCanNoLongerBeBookedAreMarked() throws Exception {
        bookViaApi(slot(10, 0));
        UUID doctor = physician.staffMemberId();
        assertBookable(doctor, true);

        deactivate(physician.accountId());
        assertBookable(doctor, false);
        database().asAdministrator("UPDATE user_accounts SET status = 'ACTIVE' WHERE id = ?", physician.accountId());
        assertBookable(doctor, true);

        UUID department = database().admin().sql("SELECT department_id FROM doctor_departments WHERE staff_member_id = ?")
            .param(doctor).query(UUID.class).single();
        database().asAdministrator("DELETE FROM doctor_departments WHERE staff_member_id = ?", doctor);
        assertBookable(doctor, false);
        database().asAdministrator("INSERT INTO doctor_departments (staff_member_id, department_id) VALUES (?, ?)", doctor, department);
        assertBookable(doctor, true);

        database().asAdministrator("DELETE FROM doctor_departments WHERE staff_member_id = ?", doctor);
        database().asAdministrator("UPDATE staff_members SET role_id = (SELECT id FROM roles WHERE code = 'Nurse') WHERE id = ?", doctor);
        assertBookable(doctor, false);
    }

    private void assertBookable(UUID doctor, boolean expected) throws Exception {
        mvc.perform(as(receptionistToken, get("/api/v1/appointments/history-clinicians"))).andExpect(status().isOk())
            .andExpect(jsonPath("$[?(@.id == '" + doctor + "')].bookable").value(expected));
        mvc.perform(as(receptionistToken, get("/api/v1/appointments/slots")).param("clinicianId", doctor.toString())
            .param("date", DAY.toString())).andExpect(expected ? status().isOk() : status().isNotFound());
    }

    @Test
    void doctorsWithoutAppointmentsAreNotListed() throws Exception {
        bookViaApi(slot(9, 0));

        mvc.perform(as(receptionistToken, get("/api/v1/appointments/history-clinicians")))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$[*].id", hasItem(physician.staffMemberId().toString())))
            .andExpect(jsonPath("$[*].id", not(hasItem(otherPhysician.staffMemberId().toString()))));
    }

    @Test
    void onlyStaffWhoMayViewAnyScheduleCanUseTheHistoricalLookup() throws Exception {
        bookViaApi(slot(9, 15));

        mvc.perform(as(login(otherPhysician), get("/api/v1/appointments/history-clinicians")))
            .andExpect(status().isForbidden());
        mvc.perform(as(login(StaffRole.NURSE), get("/api/v1/appointments/history-clinicians")))
            .andExpect(status().isForbidden());
        mvc.perform(get("/api/v1/appointments/history-clinicians")).andExpect(status().isUnauthorized());
    }
}
