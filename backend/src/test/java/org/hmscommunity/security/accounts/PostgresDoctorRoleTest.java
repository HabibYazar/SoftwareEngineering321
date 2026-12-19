package org.hmscommunity.security.accounts;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hmscommunity.testsupport.ApiTestSupport.bearer;
import static org.hmscommunity.testsupport.ApiTestSupport.json;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.hmscommunity.security.StaffRole;
import org.hmscommunity.testsupport.PostgresAppointmentSupport;
import org.hmscommunity.testsupport.PostgresTestDatabase.Physician;
import org.hmscommunity.testsupport.RequiresPostgres;
import org.hmscommunity.testsupport.SyntheticStaff;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;

/** US-02 / US-05 (#323): ayrı Doktor rolü her yerde hekim sayılır ve izinleri Hekim'den bağımsız değiştirilir. */
@RequiresPostgres
class PostgresDoctorRoleTest extends PostgresAppointmentSupport {

    private static final ObjectMapper JSON = new ObjectMapper();

    private Physician doctor;
    private String admin;

    @BeforeEach
    void createDoctor() throws Exception {
        doctor = database().createPhysician(StaffRole.DOCTOR);
        admin = login(StaffRole.ADMINISTRATOR);
    }

    private Set<String> permissionsOf(String role) {
        return new HashSet<>(database().admin().sql("""
                SELECT p.code FROM role_permissions rp JOIN permissions p ON p.id = rp.permission_id
                JOIN roles r ON r.id = rp.role_id WHERE r.code = ?
                """).param(role).query(String.class).list());
    }

    @Test
    void doctorIsAPhysicianCategoryRoleWithThePhysicianPermissions() {
        assertThat(database().admin().sql("SELECT is_physician FROM roles WHERE code = 'Doctor'").query(Boolean.class).single())
            .isTrue();
        assertThat(database().admin().sql("SELECT is_physician FROM roles WHERE code = 'Nurse'").query(Boolean.class).single())
            .isFalse();
        assertThat(permissionsOf("Doctor")).isNotEmpty().isEqualTo(permissionsOf("Physician"));
    }

    @Test
    void doctorSignsInWithTheDoctorRoleAndIsListedInTheRoleMatrix() throws Exception {
        mvc.perform(post("/api/v1/auth/login").contentType(MediaType.APPLICATION_JSON)
                .content(json(Map.of("username", doctor.username(), "password", SyntheticStaff.PASSWORD))))
            .andExpect(status().isOk()).andExpect(jsonPath("$.role").value("Doctor"));

        JsonNode matrix = JSON.readTree(mvc.perform(get("/api/v1/role-permissions").header(HttpHeaders.AUTHORIZATION, bearer(admin)))
            .andExpect(status().isOk()).andReturn().getResponse().getContentAsString());
        assertThat(matrix.get("roles").findValuesAsText("role")).contains("Physician", "Doctor");
    }

    /** Dizin, randevu, kendi programı ve muayene: Doktor, Hekim ile aynı yollardan geçer. */
    @Test
    void doctorIsInTheDirectoryBookableAndExaminesOwnPatients() throws Exception {
        String doctorToken = login(doctor);
        assertThat(JSON.readTree(mvc.perform(get("/api/v1/staff").header(HttpHeaders.AUTHORIZATION, bearer(receptionistToken)))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString()).findValuesAsText("id"))
            .contains(doctor.staffMemberId().toString());

        Map<String, Object> booking = body(slot(10, 0));
        booking.put("clinicianId", doctor.staffMemberId().toString());
        String created = mvc.perform(post("/api/v1/appointments").header(HttpHeaders.AUTHORIZATION, bearer(receptionistToken))
                .contentType(MediaType.APPLICATION_JSON).content(json(booking)))
            .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString();
        String appointmentId = JSON.readTree(created).get("id").asText();

        mvc.perform(get("/api/v1/appointments").param("date", DAY.toString()).header(HttpHeaders.AUTHORIZATION, bearer(doctorToken)))
            .andExpect(status().isOk()).andExpect(jsonPath("$[0].id").value(appointmentId));
        mvc.perform(get("/api/v1/appointments").param("date", DAY.toString())
                .param("clinicianId", physician.staffMemberId().toString()).header(HttpHeaders.AUTHORIZATION, bearer(doctorToken)))
            .andExpect(status().isForbidden());
        // Gelecek bir günün randevusu başlatılamaz (#304); muayene yolunu bugünkü randevuyla dene.
        booking.put("startsAt", slot(11, 0).toString());
        booking.put("endsAt", slot(11, 15).toString());
        UUID today = UUID.fromString(JSON.readTree(mvc.perform(post("/api/v1/appointments")
                .header(HttpHeaders.AUTHORIZATION, bearer(receptionistToken)).contentType(MediaType.APPLICATION_JSON).content(json(booking)))
            .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString()).get("id").asText());
        moveAppointment(today, java.time.LocalDate.now(ZONE), java.time.LocalTime.of(8, 0));
        mvc.perform(post("/api/v1/encounters").header(HttpHeaders.AUTHORIZATION, bearer(doctorToken))
                .contentType(MediaType.APPLICATION_JSON).content(json(Map.of("appointmentId", today.toString()))))
            .andExpect(status().isCreated()).andExpect(jsonPath("$.status").value("IN_EXAMINATION"));
    }

    @Test
    void administratorChangesDoctorAndPhysicianPermissionsSeparately() throws Exception {
        String doctorToken = login(doctor);
        String physicianToken = login(physician);
        String history = "/api/v1/patients/" + patientId + "/medical-history";
        mvc.perform(put("/api/v1/role-permissions/Doctor/CLINICAL_RECORD_VIEW").header(HttpHeaders.AUTHORIZATION, bearer(admin)))
            .andExpect(status().isNoContent());
        try {
            mvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders
                    .delete("/api/v1/role-permissions/Doctor/CLINICAL_RECORD_VIEW").header(HttpHeaders.AUTHORIZATION, bearer(admin)))
                .andExpect(status().isNoContent());
            mvc.perform(get(history).header(HttpHeaders.AUTHORIZATION, bearer(doctorToken))).andExpect(status().isForbidden());
            mvc.perform(get(history).header(HttpHeaders.AUTHORIZATION, bearer(physicianToken))).andExpect(status().isOk());
        } finally {
            mvc.perform(put("/api/v1/role-permissions/Doctor/CLINICAL_RECORD_VIEW").header(HttpHeaders.AUTHORIZATION, bearer(admin)))
                .andExpect(status().isNoContent());
        }
        mvc.perform(get(history).header(HttpHeaders.AUTHORIZATION, bearer(login(doctor)))).andExpect(status().isOk());
    }

    /** Departman ataması API üzerinden yapılır; Hekim -> Doktor ataması korur, hekim dışı role geçiş kaldırır. */
    @Test
    void departmentAssignmentFollowsThePhysicianCategory() throws Exception {
        UUID department = database().admin().sql("SELECT id FROM departments WHERE name = 'Kardiyoloji'").query(UUID.class).single();
        StaffAccount account = account(doctor.accountId());
        mvc.perform(put("/api/v1/staff-accounts/" + doctor.accountId() + "/department").header(HttpHeaders.AUTHORIZATION, bearer(admin))
                .contentType(MediaType.APPLICATION_JSON).content(json(Map.of("departmentId", department.toString()))))
            .andExpect(status().isOk()).andExpect(jsonPath("$.role").value("Doctor"))
            .andExpect(jsonPath("$.departmentId").value(department.toString()));

        changeRole(doctor.accountId(), "Physician", account.version());
        assertThat(departmentOf(doctor.staffMemberId())).isEqualTo(department);
        changeRole(doctor.accountId(), "Doctor", account(doctor.accountId()).version());
        assertThat(departmentOf(doctor.staffMemberId())).isEqualTo(department);
        changeRole(doctor.accountId(), "Nurse", account(doctor.accountId()).version());
        assertThat(departmentOf(doctor.staffMemberId())).isNull();

        mvc.perform(put("/api/v1/staff-accounts/" + doctor.accountId() + "/department").header(HttpHeaders.AUTHORIZATION, bearer(admin))
                .contentType(MediaType.APPLICATION_JSON).content(json(Map.of("departmentId", department.toString()))))
            .andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("DOCTOR_ASSIGNMENT_CONFLICT"));
    }

    @Test
    void shiftsAcceptDoctorsButNotOtherRoles() {
        database().asAdministrator("INSERT INTO physician_shifts (staff_member_id, shift_type, starts_at, ends_at) "
            + "VALUES (?, 'ON_CALL', date_trunc('hour', now()) + interval '30 days', date_trunc('hour', now()) + interval '31 days')",
            doctor.staffMemberId());
        assertThat(database().admin().sql("SELECT count(*) FROM physician_shifts WHERE staff_member_id = ?")
            .param(doctor.staffMemberId()).query(Long.class).single()).isEqualTo(1);
        UUID nurse = database().admin().sql("SELECT staff_member_id FROM user_accounts WHERE id = ?")
            .param(database().accountId(StaffRole.NURSE)).query(UUID.class).single();
        org.assertj.core.api.Assertions.assertThatThrownBy(() -> database().asAdministrator(
                "INSERT INTO physician_shifts (staff_member_id, shift_type, starts_at, ends_at) "
                + "VALUES (?, 'DAY', date_trunc('hour', now()) + interval '30 days', date_trunc('hour', now()) + interval '31 days')", nurse))
            .hasMessageContaining("SHIFT_STAFF_NOT_PHYSICIAN");
    }

    private record StaffAccount(long version) {
    }

    private StaffAccount account(UUID accountId) throws Exception {
        JsonNode list = JSON.readTree(mvc.perform(get("/api/v1/staff-accounts").header(HttpHeaders.AUTHORIZATION, bearer(admin)))
            .andExpect(status().isOk()).andReturn().getResponse().getContentAsString());
        for (JsonNode item : list) {
            if (item.get("id").asText().equals(accountId.toString())) {
                return new StaffAccount(item.get("version").asLong());
            }
        }
        throw new AssertionError("account not listed");
    }

    private void changeRole(UUID accountId, String role, long version) throws Exception {
        mvc.perform(put("/api/v1/staff-accounts/" + accountId).header(HttpHeaders.AUTHORIZATION, bearer(admin))
                .contentType(MediaType.APPLICATION_JSON)
                .content(json(Map.of("firstName", "Sentetik", "lastName", "Doktor", "role", role, "version", version))))
            .andExpect(status().isOk()).andExpect(jsonPath("$.role").value(role));
    }

    private UUID departmentOf(UUID staffMemberId) {
        List<UUID> rows = database().admin().sql("SELECT department_id FROM doctor_departments WHERE staff_member_id = ?")
            .param(staffMemberId).query(UUID.class).list();
        return rows.isEmpty() ? null : rows.get(0);
    }
}
