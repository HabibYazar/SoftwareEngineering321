package org.hmscommunity.appointments.infrastructure;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hmscommunity.testsupport.ApiTestSupport.bearer;
import static org.hmscommunity.testsupport.ApiTestSupport.json;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.time.Instant;
import java.util.HashMap;
import java.util.Map;
import java.util.UUID;
import org.hmscommunity.security.StaffRole;
import org.hmscommunity.testsupport.PostgresAppointmentSupport;
import org.hmscommunity.testsupport.RequiresPostgres;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

/** US-25 (#320): vardiya uç noktaları ve vardiyaları da kapsayan boş slotlar, gerçek PostgreSQL ile. */
@RequiresPostgres
class PostgresShiftTest extends PostgresAppointmentSupport {

    private static final ObjectMapper JSON = new ObjectMapper();
    private String admin;

    @BeforeEach
    void signIn() throws Exception {
        admin = login(StaffRole.ADMINISTRATOR);
    }

    private ResultActions call(MockHttpServletRequestBuilder request, String token, Object body) throws Exception {
        request.header(HttpHeaders.AUTHORIZATION, bearer(token));
        if (body != null) {
            request.contentType(MediaType.APPLICATION_JSON).content(json(body));
        }
        return mvc.perform(request);
    }

    private static Map<String, Object> shift(UUID physicianId, String type, Instant start, Instant end, String hours) {
        Map<String, Object> body = new HashMap<>();
        body.put("physicianId", physicianId.toString());
        body.put("shiftType", type);
        body.put("startsAt", start.toString());
        if (end != null) {
            body.put("endsAt", end.toString());
        }
        if (hours != null) {
            body.put("durationHours", hours);
        }
        return body;
    }

    @Test
    void multiDayShiftIsOneAuditedRecordAndOverlapsAreRejected() throws Exception {
        JsonNode created = JSON.readTree(call(post("/api/v1/shifts"), admin,
                shift(physician.staffMemberId(), "ON_CALL", slot(20, 0), null, "72"))
            .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString());
        UUID id = UUID.fromString(created.get("id").asText());
        assertThat(created.get("durationHours").decimalValue()).isEqualByComparingTo("72");
        assertThat(created.get("endsAt").asText()).isEqualTo(DAY.plusDays(3) + "T20:00:00+03:00");
        assertThat(created.get("physicianName").asText()).isNotBlank();
        assertThat(database().admin().sql("SELECT count(*) FROM physician_shifts WHERE staff_member_id = ?")
            .param(physician.staffMemberId()).query(Long.class).single()).isEqualTo(1);

        call(post("/api/v1/shifts"), admin, shift(physician.staffMemberId(), "DAY", slot(21, 0), slot(23, 0), null))
            .andExpect(status().isBadRequest()).andExpect(jsonPath("$.code").value("SHIFT_OVERLAP"));
        call(post("/api/v1/shifts"), admin, shift(physician.staffMemberId(), "DAY", slot(18, 0), slot(20, 0), null))
            .andExpect(status().isCreated());
        call(post("/api/v1/shifts"), admin, shift(physician.staffMemberId(), "DAY", slot(20, 0), slot(18, 0), null))
            .andExpect(status().isBadRequest()).andExpect(jsonPath("$.errors[0].code").value("END_BEFORE_START"));

        call(put("/api/v1/shifts/" + id), admin, Map.of("physicianId", physician.staffMemberId().toString(), "shiftType", "NIGHT",
                "startsAt", slot(20, 0).toString(), "durationHours", "48", "note", "Sentetik nöbet", "version", 0))
            .andExpect(status().isOk()).andExpect(jsonPath("$.durationHours").value(48.0))
            .andExpect(jsonPath("$.shiftType").value("NIGHT"));
        call(get("/api/v1/shifts").param("physicianId", physician.staffMemberId().toString())
                .param("from", DAY.toString()).param("to", DAY.plusDays(3).toString()), admin, null)
            .andExpect(status().isOk()).andExpect(jsonPath("$.length()").value(2))
            .andExpect(jsonPath("$[0].startsAt").value(DAY + "T18:00:00+03:00"));
        call(delete("/api/v1/shifts/" + id), admin, null).andExpect(status().isNoContent());
        call(delete("/api/v1/shifts/" + id), admin, null).andExpect(status().isNotFound());

        assertThat(auditEventsSinceTestStart()).filteredOn(event -> "PHYSICIAN_SHIFT".equals(event.entityType())
                && id.equals(event.entityId()))
            .extracting(AuditRow::action).containsExactly("RECORD_CREATE", "RECORD_UPDATE", "RECORD_DELETE");
    }

    @Test
    void shiftsOnlyForPhysiciansAndOnlyByAdministrators() throws Exception {
        UUID nurseStaff = database().admin().sql("SELECT staff_member_id FROM user_accounts WHERE id = ?")
            .param(database().accountId(StaffRole.NURSE)).query(UUID.class).single();
        call(post("/api/v1/shifts"), admin, shift(nurseStaff, "DAY", slot(8, 0), null, "8"))
            .andExpect(status().isBadRequest()).andExpect(jsonPath("$.code").value("SHIFT_STAFF_NOT_PHYSICIAN"));
        call(post("/api/v1/shifts"), admin, shift(UUID.randomUUID(), "DAY", slot(8, 0), null, "8"))
            .andExpect(status().isNotFound());
        for (String token : new String[] {receptionistToken, login(physician), login(StaffRole.NURSE)}) {
            call(post("/api/v1/shifts"), token, shift(physician.staffMemberId(), "DAY", slot(8, 0), null, "8"))
                .andExpect(status().isForbidden());
            call(get("/api/v1/shifts"), token, null).andExpect(status().isForbidden());
        }
    }

    /** Vardiya, haftalık saatlerin dışında da boş slot üretir ve randevu alınabilir (V20 physician_available_periods). */
    @Test
    void freeSlotsAndBookingFollowShiftsOutsideWeeklyHours() throws Exception {
        String slots = "/api/v1/appointments/available-slots";
        JsonNode before = JSON.readTree(call(get(slots).param("clinicianId", physician.staffMemberId().toString())
            .param("date", DAY.toString()), receptionistToken, null).andExpect(status().isOk()).andReturn().getResponse().getContentAsString());
        assertThat(before.size()).isEqualTo(32);
        Map<String, Object> outside = body(slot(21, 0));
        call(post("/api/v1/appointments"), receptionistToken, outside).andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.errors[0].code").value("OutsideWorkingHours"));

        call(post("/api/v1/shifts"), admin, shift(physician.staffMemberId(), "NIGHT", slot(20, 0), null, "3"))
            .andExpect(status().isCreated());

        JsonNode after = JSON.readTree(call(get(slots).param("clinicianId", physician.staffMemberId().toString())
            .param("date", DAY.toString()), receptionistToken, null).andExpect(status().isOk()).andReturn().getResponse().getContentAsString());
        assertThat(after.size()).isEqualTo(32 + 12);
        assertThat(after.get(after.size() - 1).get("startsAt").asText()).isEqualTo(DAY + "T22:45:00+03:00");
        call(post("/api/v1/appointments"), receptionistToken, outside).andExpect(status().isCreated());
        Map<String, Object> afterShift = body(slot(23, 0));
        call(post("/api/v1/appointments"), receptionistToken, afterShift).andExpect(status().isBadRequest());
    }
}
