package org.hmscommunity.security.accounts;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hmscommunity.testsupport.ApiTestSupport.bearer;
import static org.hmscommunity.testsupport.ApiTestSupport.json;
import static org.hmscommunity.testsupport.ApiTestSupport.loginJson;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.hmscommunity.security.StaffRole;
import org.hmscommunity.testsupport.PostgresIntegrationTest;
import org.hmscommunity.testsupport.RequiresPostgres;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

/**
 * US-05 (#170): personel hesabı yönetimi, rol–yetki matrisi ve departman ekleme; gerçek PostgreSQL şeması ve
 * veritabanının izin/son yönetici/oturum kurallarıyla.
 */
@RequiresPostgres
class PostgresStaffAccountApiTest extends PostgresIntegrationTest {

    private static final ObjectMapper JSON = new ObjectMapper();
    private static final String TEMPORARY_PASSWORD = "synthetic-Temp-Pass-01";

    private String admin;

    @BeforeEach
    void signIn() throws Exception {
        admin = login(StaffRole.ADMINISTRATOR);
    }

    @Test
    void createdAccountCanSignInAndIsListedWithoutItsPassword() throws Exception {
        String username = "it.nurse-" + suffix();
        JsonNode created = create(username, "Nurse").andExpect(status().isCreated()).andReturn().getResponse()
            .getContentAsString(StandardCharsets.UTF_8).transform(this::parse);

        assertThat(created.get("username").asText()).isEqualTo(username);
        assertThat(created.get("role").asText()).isEqualTo("Nurse");
        assertThat(created.get("status").asText()).isEqualTo("ACTIVE");
        assertThat(created.get("displayName").asText()).isEqualTo("Uzm. Sentetik Hemşire");
        assertThat(created.has("password")).isFalse();
        assertThat(login(username, TEMPORARY_PASSWORD)).isNotBlank();

        JsonNode list = parse(perform(get("/api/v1/staff-accounts")).andExpect(status().isOk()).andReturn()
            .getResponse().getContentAsString(StandardCharsets.UTF_8));
        assertThat(list.toString()).contains(username).doesNotContain("password").doesNotContain("$2a$");
        assertThat(database().admin().sql("SELECT must_change_password FROM user_accounts WHERE username = ?")
            .param(username).query(Boolean.class).single()).isTrue();
        assertThat(auditEventsSinceTestStart("ACCOUNT_CREATED")).hasSize(1);
    }

    @Test
    void invalidOrDuplicateAccountsAreRejected() throws Exception {
        String username = "it.dup-" + suffix();
        create(username, "Receptionist").andExpect(status().isCreated());

        create(username.toUpperCase(), "Receptionist").andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.errors[0].field").value("username"));
        Map<String, Object> shortPassword = account("it.short-" + suffix(), "Nurse");
        shortPassword.put("password", "too-short");
        perform(post("/api/v1/staff-accounts").contentType(MediaType.APPLICATION_JSON).content(json(shortPassword)))
            .andExpect(status().isBadRequest()).andExpect(jsonPath("$.errors[0].field").value("password"));
        create("Bad Name!", "Nurse").andExpect(status().isBadRequest());
    }

    @Test
    void roleChangeEndsSessionsAndStaleVersionIsAConflict() throws Exception {
        String username = "it.role-" + suffix();
        JsonNode created = parse(create(username, "Receptionist").andReturn().getResponse()
            .getContentAsString(StandardCharsets.UTF_8));
        String token = login(username, TEMPORARY_PASSWORD);
        String id = created.get("id").asText();

        Map<String, Object> changes = new HashMap<>(Map.of("firstName", "Sentetik", "lastName", "Hekim",
            "role", "Physician", "version", created.get("version").asLong()));
        perform(put("/api/v1/staff-accounts/" + id).contentType(MediaType.APPLICATION_JSON).content(json(changes)))
            .andExpect(status().isOk()).andExpect(jsonPath("$.role").value("Physician"));

        mvc.perform(get("/api/v1/patients").param("q", "x").header(HttpHeaders.AUTHORIZATION, bearer(token)))
            .andExpect(status().isUnauthorized());
        perform(put("/api/v1/staff-accounts/" + id).contentType(MediaType.APPLICATION_JSON).content(json(changes)))
            .andExpect(status().isConflict());
    }

    @Test
    void deactivatedAccountCannotSignInAndAdministratorCannotDeactivateThemselves() throws Exception {
        String username = "it.off-" + suffix();
        String id = parse(create(username, "LabTechnician").andReturn().getResponse()
            .getContentAsString(StandardCharsets.UTF_8)).get("id").asText();

        perform(post("/api/v1/staff-accounts/" + id + "/deactivate")).andExpect(status().isOk())
            .andExpect(jsonPath("$.status").value("DEACTIVATED"));
        mvc.perform(post("/api/v1/auth/login").contentType(MediaType.APPLICATION_JSON)
                .content(loginJson(username, TEMPORARY_PASSWORD)))
            .andExpect(status().isUnauthorized());
        perform(post("/api/v1/staff-accounts/" + id + "/activate")).andExpect(status().isOk())
            .andExpect(jsonPath("$.status").value("ACTIVE"));
        assertThat(login(username, TEMPORARY_PASSWORD)).isNotBlank();

        UUID self = database().accountId(StaffRole.ADMINISTRATOR);
        perform(post("/api/v1/staff-accounts/" + self + "/deactivate")).andExpect(status().isConflict())
            .andExpect(jsonPath("$.code").value("SELF_DEACTIVATION"));
        perform(post("/api/v1/staff-accounts/" + UUID.randomUUID() + "/deactivate")).andExpect(status().isNotFound());
    }

    @Test
    void administratorCannotChangeTheirOwnRole() throws Exception {
        UUID self = database().accountId(StaffRole.ADMINISTRATOR);
        long version = database().admin().sql("""
                SELECT s.version FROM staff_members s JOIN user_accounts a ON a.staff_member_id = s.id WHERE a.id = ?
                """).param(self).query(Long.class).single();

        perform(put("/api/v1/staff-accounts/" + self).contentType(MediaType.APPLICATION_JSON).content(json(Map.of(
                "firstName", "Sentetik", "lastName", "Yonetici", "role", "Receptionist", "version", version))))
            .andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("SELF_ROLE_CHANGE"));
    }

    @Test
    void passwordResetReplacesThePasswordAndEndsSessions() throws Exception {
        String username = "it.reset-" + suffix();
        String id = parse(create(username, "Nurse").andReturn().getResponse()
            .getContentAsString(StandardCharsets.UTF_8)).get("id").asText();
        String oldSession = login(username, TEMPORARY_PASSWORD);

        perform(put("/api/v1/staff-accounts/" + id + "/password").contentType(MediaType.APPLICATION_JSON)
                .content(json(Map.of("password", "synthetic-Second-Pass-02"))))
            .andExpect(status().isNoContent());

        mvc.perform(post("/api/v1/auth/logout").header(HttpHeaders.AUTHORIZATION, bearer(oldSession)))
            .andExpect(status().isUnauthorized());
        mvc.perform(post("/api/v1/auth/login").contentType(MediaType.APPLICATION_JSON)
                .content(loginJson(username, TEMPORARY_PASSWORD)))
            .andExpect(status().isUnauthorized());
        assertThat(login(username, "synthetic-Second-Pass-02")).isNotBlank();
        assertThat(auditEventsSinceTestStart().toString()).doesNotContain("synthetic-Second-Pass-02");
    }

    @Test
    void physicianIsAssignedToOneDepartmentAndAppearsInTheDirectory() throws Exception {
        String username = "it.doc-" + suffix();
        String id = parse(create(username, "Physician").andReturn().getResponse()
            .getContentAsString(StandardCharsets.UTF_8)).get("id").asText();
        String department = database().admin().sql("SELECT id::text FROM departments WHERE name = 'Nöroloji'")
            .query(String.class).single();

        perform(put("/api/v1/staff-accounts/" + id + "/department").contentType(MediaType.APPLICATION_JSON)
                .content(json(Map.of("departmentId", department))))
            .andExpect(status().isOk()).andExpect(jsonPath("$.departmentId").value(department));
        String directory = perform(get("/api/v1/staff").param("department", "Nöroloji")).andExpect(status().isOk())
            .andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8);
        assertThat(directory).contains("Uzm. Sentetik Hemşire");

        Map<String, Object> none = new HashMap<>();
        none.put("departmentId", null);
        perform(put("/api/v1/staff-accounts/" + id + "/department").contentType(MediaType.APPLICATION_JSON)
                .content(json(none)))
            .andExpect(status().isOk()).andExpect(jsonPath("$.departmentId").isEmpty());

        String nurse = parse(create("it.nodoc-" + suffix(), "Nurse").andReturn().getResponse()
            .getContentAsString(StandardCharsets.UTF_8)).get("id").asText();
        perform(put("/api/v1/staff-accounts/" + nurse + "/department").contentType(MediaType.APPLICATION_JSON)
                .content(json(Map.of("departmentId", department))))
            .andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("DOCTOR_ASSIGNMENT_CONFLICT"));
    }

    @Test
    void permissionGrantTakesEffectWithoutRedeploymentAndAdministratorIsLocked() throws Exception {
        String nurse = login(StaffRole.NURSE);
        mvc.perform(get("/api/v1/departments").header(HttpHeaders.AUTHORIZATION, bearer(nurse)))
            .andExpect(status().isForbidden());

        perform(put("/api/v1/role-permissions/Nurse/DOCTOR_DIRECTORY_VIEW")).andExpect(status().isNoContent());
        try {
            mvc.perform(get("/api/v1/departments").header(HttpHeaders.AUTHORIZATION, bearer(nurse)))
                .andExpect(status().isOk());
            JsonNode matrix = parse(perform(get("/api/v1/role-permissions")).andExpect(status().isOk()).andReturn()
                .getResponse().getContentAsString(StandardCharsets.UTF_8));
            assertThat(matrix.get("permissions").size()).isGreaterThanOrEqualTo(19);
            // V17 (#166) ve V18 (#173) hemşireye WARD_OCCUPANCY_VIEW ve ADMISSION_VIEW de verir. Burada yalnızca
            // verilen yetkinin yeniden dağıtım gerekmeden hemşirenin listesinde göründüğü denetlenir.
            JsonNode nurseGrants = null;
            for (JsonNode row : matrix.get("roles")) {
                if ("Nurse".equals(row.get("role").asText())) {
                    nurseGrants = row.get("permissions");
                }
            }
            assertThat(JSON.convertValue(nurseGrants, String[].class)).contains("DOCTOR_DIRECTORY_VIEW");
        } finally {
            perform(delete("/api/v1/role-permissions/Nurse/DOCTOR_DIRECTORY_VIEW")).andExpect(status().isNoContent());
        }
        mvc.perform(get("/api/v1/departments").header(HttpHeaders.AUTHORIZATION, bearer(nurse)))
            .andExpect(status().isForbidden());

        perform(delete("/api/v1/role-permissions/Administrator/PATIENT_VIEW")).andExpect(status().isConflict())
            .andExpect(jsonPath("$.code").value("ADMINISTRATOR_PERMISSIONS_LOCKED"));
        perform(put("/api/v1/role-permissions/Nurse/NOT_A_PERMISSION")).andExpect(status().isNotFound());
        assertThat(auditEventsSinceTestStart("ROLE_PERMISSION_GRANTED")).hasSize(1);
        assertThat(auditEventsSinceTestStart("ROLE_PERMISSION_REVOKED")).hasSize(1);
    }

    /** US-05: arayüzün menüsü bu listeden kurulur; açık oturum değişikliği yeniden giriş yapmadan görür. */
    @Test
    void openSessionSeesGrantedAndRevokedPermissionsWithoutSigningInAgain() throws Exception {
        String nurse = login(StaffRole.NURSE);
        assertThat(sessionPermissions(nurse)).doesNotContain("DOCTOR_DIRECTORY_VIEW").contains("WARD_OCCUPANCY_VIEW");

        perform(put("/api/v1/role-permissions/Nurse/DOCTOR_DIRECTORY_VIEW")).andExpect(status().isNoContent());
        try {
            assertThat(sessionPermissions(nurse)).contains("DOCTOR_DIRECTORY_VIEW", "WARD_OCCUPANCY_VIEW");
        } finally {
            perform(delete("/api/v1/role-permissions/Nurse/DOCTOR_DIRECTORY_VIEW")).andExpect(status().isNoContent());
        }
        assertThat(sessionPermissions(nurse)).doesNotContain("DOCTOR_DIRECTORY_VIEW");
    }

    /** Backend'in henüz korumadığı izinler (laboratuvar, check-in) de listelenir; yönetici kataloğun tamamını alır. */
    @Test
    void sessionListsTheWholeCatalogueOfTheRole() throws Exception {
        List<String> catalogue = database().admin().sql("SELECT code FROM permissions ORDER BY id")
            .query(String.class).list();

        assertThat(sessionPermissions(admin)).containsExactlyElementsOf(catalogue)
            .contains("LAB_WORKLIST_VIEW", "APPOINTMENT_CHECK_IN");
        for (StaffRole role : StaffRole.values()) {
            if (role != StaffRole.ADMINISTRATOR) {
                assertThat(sessionPermissions(login(role))).as(role.apiName())
                    .containsExactlyElementsOf(database().admin().sql("""
                            SELECT p.code FROM role_permissions rp JOIN permissions p ON p.id = rp.permission_id
                            JOIN roles r ON r.id = rp.role_id WHERE r.code = ? ORDER BY p.id
                            """).param(role.apiName()).query(String.class).list());
            }
        }
    }

    @Test
    void departmentsAreAddedOnceCaseInsensitively() throws Exception {
        String name = "Sentetik Bölüm " + suffix();

        perform(post("/api/v1/departments").contentType(MediaType.APPLICATION_JSON).content(json(Map.of("name", "  " + name + " "))))
            .andExpect(status().isCreated()).andExpect(jsonPath("$.name").value(name));
        try {
            perform(post("/api/v1/departments").contentType(MediaType.APPLICATION_JSON)
                    .content(json(Map.of("name", name.toUpperCase()))))
                .andExpect(status().isBadRequest()).andExpect(jsonPath("$.errors[0].field").value("name"));
            perform(post("/api/v1/departments").contentType(MediaType.APPLICATION_JSON).content(json(Map.of("name", " "))))
                .andExpect(status().isBadRequest());
        } finally {
            // Paylaşılan test veritabanındaki departman listesi testleri (US-09) etkilenmesin.
            database().asAdministrator("UPDATE departments SET is_active = false WHERE name = ?", name);
        }
    }

    @ParameterizedTest
    @EnumSource(value = StaffRole.class, names = "ADMINISTRATOR", mode = EnumSource.Mode.EXCLUDE)
    void otherRolesCannotManageStaff(StaffRole role) throws Exception {
        String token = login(role);

        for (MockHttpServletRequestBuilder request : new MockHttpServletRequestBuilder[] {
            get("/api/v1/staff-accounts"),
            post("/api/v1/staff-accounts").contentType(MediaType.APPLICATION_JSON).content(json(account("it.x-" + suffix(), "Nurse"))),
            get("/api/v1/role-permissions"),
            put("/api/v1/role-permissions/Nurse/PATIENT_VIEW"),
            post("/api/v1/departments").contentType(MediaType.APPLICATION_JSON).content(json(Map.of("name", "X " + suffix())))}) {
            mvc.perform(request.header(HttpHeaders.AUTHORIZATION, bearer(token))).andExpect(status().isForbidden());
        }
    }

    private List<String> sessionPermissions(String token) throws Exception {
        JsonNode session = parse(mvc.perform(get("/api/v1/auth/session").header(HttpHeaders.AUTHORIZATION, bearer(token)))
            .andExpect(status().isOk()).andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8));
        return List.of(JSON.convertValue(session.get("permissions"), String[].class));
    }

    private ResultActions create(String username, String role) throws Exception {
        return perform(post("/api/v1/staff-accounts").contentType(MediaType.APPLICATION_JSON)
            .content(json(account(username, role))));
    }

    private static Map<String, Object> account(String username, String role) {
        return new HashMap<>(Map.of("username", username, "firstName", "Sentetik", "lastName", "Hemşire",
            "title", "Uzm.", "role", role, "password", TEMPORARY_PASSWORD));
    }

    private ResultActions perform(MockHttpServletRequestBuilder request) throws Exception {
        return mvc.perform(request.header(HttpHeaders.AUTHORIZATION, bearer(admin)));
    }

    private JsonNode parse(String body) {
        try {
            return JSON.readTree(body);
        } catch (Exception ex) {
            throw new IllegalStateException(ex);
        }
    }

    private static String suffix() {
        return UUID.randomUUID().toString().substring(0, 8);
    }
}
