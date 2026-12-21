package org.hmscommunity.analytics;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hmscommunity.testsupport.ApiTestSupport.bearer;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;
import org.hmscommunity.security.StaffRole;
import org.hmscommunity.testsupport.PostgresAppointmentSupport;
import org.hmscommunity.testsupport.PostgresTestDatabase.Physician;
import org.hmscommunity.testsupport.RequiresPostgres;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpHeaders;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

/** Gösterge paneli, hekim etkinliği ve gün slotları, gerçek PostgreSQL ile: sayılar kayıtlardan bağımsız olarak doğrulanır. */
@RequiresPostgres
class PostgresAnalyticsTest extends PostgresAppointmentSupport {

    private static final ObjectMapper JSON = new ObjectMapper();
    private static final List<String> SECTIONS = List.of("patients", "appointments", "admissions", "beds", "staff", "laboratory");

    private JsonNode read(String token, MockHttpServletRequestBuilder request) throws Exception {
        return JSON.readTree(mvc.perform(request.header(HttpHeaders.AUTHORIZATION, bearer(token))).andExpect(status().isOk())
            .andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8));
    }

    private static List<String> visibleSections(JsonNode dashboard) {
        return SECTIONS.stream().filter(dashboard::hasNonNull).toList();
    }

    private static long count(String sql, Object... parameters) {
        return database().admin().sql(sql).params(parameters).query(Long.class).single();
    }

    @Test
    void sectionsFollowTheRolesPermissions() throws Exception {
        Map<StaffRole, List<String>> sections = new TreeMap<>();
        for (StaffRole role : StaffRole.values()) {
            sections.put(role, visibleSections(read(login(role), get("/api/v1/dashboard"))));
        }

        assertThat(sections.get(StaffRole.ADMINISTRATOR)).isEqualTo(SECTIONS);
        assertThat(sections.get(StaffRole.RECEPTIONIST)).containsExactly("patients", "appointments", "admissions", "beds", "staff");
        assertThat(sections.get(StaffRole.DOCTOR)).isEqualTo(sections.get(StaffRole.PHYSICIAN))
            .containsExactly("patients", "appointments", "admissions", "beds", "laboratory");
        assertThat(sections.get(StaffRole.NURSE)).containsExactly("admissions", "beds");
        assertThat(sections.get(StaffRole.LAB_TECHNICIAN)).containsExactly("laboratory");
        assertThat(sections.get(StaffRole.CLEANING_STAFF)).isEmpty();
    }

    @Test
    void administratorTotalsMatchTheRecords() throws Exception {
        bookViaApi(slot(10, 0));
        LocalDate today = LocalDate.now(ZONE);

        JsonNode dashboard = read(login(StaffRole.ADMINISTRATOR),
            get("/api/v1/dashboard").param("from", today.minusDays(9).toString()).param("to", today.plusDays(10).toString()));

        assertThat(dashboard.get("patients").get("total").asLong()).isEqualTo(count("SELECT count(*) FROM patients"));
        JsonNode appointments = dashboard.get("appointments");
        assertThat(appointments.get("scope").asText()).isEqualTo("ALL");
        assertThat(appointments.get("range").get("total").asLong()).isEqualTo(count("""
            SELECT count(*) FROM appointments
            WHERE (starts_at AT TIME ZONE 'Europe/Istanbul')::date BETWEEN CAST(? AS date) AND CAST(? AS date)""",
            today.minusDays(9).toString(), today.plusDays(10).toString()));
        assertThat(appointments.get("daily")).hasSize(20);
        assertThat(dashboard.get("admissions").get("current").asLong())
            .isEqualTo(count("SELECT count(*) FROM admissions WHERE discharged_at IS NULL"));
        assertThat(dashboard.get("beds").get("total").asLong()).isEqualTo(count("""
            SELECT count(*) FROM hospital_beds b JOIN hospital_wards w ON w.id = b.ward_id WHERE w.is_active"""));
        JsonNode staff = dashboard.get("staff");
        assertThat(staff.get("activeDoctors").asInt()).isEqualTo(staff.get("available").asInt() + staff.get("busy").asInt()
            + staff.get("onCall").asInt() + staff.get("offDuty").asInt());
        assertThat(staff.get("coverage")).hasSize(84);
        JsonNode laboratory = dashboard.get("laboratory");
        assertThat(laboratory.get("pending").asLong() + laboratory.get("completed").asLong()).isEqualTo(count("""
            SELECT count(*) FROM lab_requests
            WHERE (created_at AT TIME ZONE 'Europe/Istanbul')::date BETWEEN CAST(? AS date) AND CAST(? AS date)""",
            today.minusDays(9).toString(), today.plusDays(10).toString()));
    }

    @Test
    void physicianSeesOnlyOwnAppointments() throws Exception {
        bookViaApi(slot(11, 0));
        bookViaApi(slot(11, 15));
        String range = DAY.toString();

        JsonNode own = read(login(physician), get("/api/v1/dashboard").param("from", range).param("to", range)).get("appointments");
        JsonNode other = read(login(otherPhysician), get("/api/v1/dashboard").param("from", range).param("to", range)).get("appointments");

        assertThat(own.get("scope").asText()).isEqualTo("OWN");
        assertThat(own.get("range").get("total").asInt()).isEqualTo(2);
        assertThat(own.path("departments").size()).as("other departments' workload is not shown").isZero();
        assertThat(other.get("range").get("total").asInt()).isZero();
    }

    @Test
    void staffActivityReportsPlannedDutyAndAppointments() throws Exception {
        bookViaApi(slot(9, 30));
        LocalDate end = DAY.plusDays(6);

        JsonNode activity = read(receptionistToken,
            get("/api/v1/staff/activity").param("from", DAY.toString()).param("to", end.toString()));

        assertThat(activity.get("dates")).hasSize(7);
        JsonNode doctor = doctor(activity, physician);
        assertThat(doctor.get("scheduledMinutes").asInt()).as("7 days, 09:00-17:00").isEqualTo(7 * 8 * 60);
        assertThat(doctor.get("weeklyAverageMinutes").asInt()).isEqualTo(7 * 8 * 60);
        assertThat(doctor.get("shiftCount").asInt()).isZero();
        assertThat(doctor.get("averageShiftMinutes").isNull()).isTrue();
        assertThat(doctor.get("appointments").get("total").asInt()).isEqualTo(1);
        assertThat(doctor.get("dailyAppointments").get(0).asInt()).isEqualTo(1);
        assertThat(doctor.get("coverage")).hasSize(84);
        assertThat(doctor(activity, otherPhysician).get("appointments").get("total").asInt()).isZero();
        mvc.perform(get("/api/v1/staff/activity").header(HttpHeaders.AUTHORIZATION, bearer(login(StaffRole.NURSE))))
            .andExpect(status().isForbidden());
    }

    private static JsonNode doctor(JsonNode activity, Physician physician) {
        for (JsonNode doctor : activity.get("doctors")) {
            if (physician.staffMemberId().toString().equals(doctor.get("id").asText())) {
                return doctor;
            }
        }
        throw new AssertionError("Doctor is missing");
    }

    @Test
    void daySlotsShowBookedAndAvailableTimes() throws Exception {
        Instant booked = slot(10, 0);
        bookViaApi(booked);

        JsonNode slots = read(receptionistToken, get("/api/v1/appointments/slots")
            .param("clinicianId", physician.staffMemberId().toString()).param("date", DAY.toString()));

        List<String> statuses = new ArrayList<>();
        slots.forEach(slot -> {
            statuses.add(slot.get("status").asText());
            if (booked.toString().equals(slot.get("startsAt").asText())) {
                assertThat(slot.get("status").asText()).isEqualTo("BOOKED");
            }
        });
        assertThat(statuses).hasSize(32).containsOnlyOnce("BOOKED").filteredOn("AVAILABLE"::equals).hasSize(31);
        mvc.perform(get("/api/v1/appointments/slots").param("clinicianId", physician.staffMemberId().toString())
            .param("date", DAY.toString()).header(HttpHeaders.AUTHORIZATION, bearer(login(StaffRole.NURSE)))).andExpect(status().isForbidden());
    }
}
