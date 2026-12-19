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
import java.util.Map;
import java.util.UUID;
import org.hmscommunity.security.StaffRole;
import org.hmscommunity.testsupport.PostgresIntegrationTest;
import org.hmscommunity.testsupport.RequiresPostgres;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.ResultActions;

/** #331 (DR-01.2): yönetici personelin kullanıcı adını değiştirir; gerçek PostgreSQL ve gerçek oturumlarla. */
@RequiresPostgres
class PostgresStaffUsernameTest extends PostgresIntegrationTest {

    private static final ObjectMapper JSON = new ObjectMapper();
    private static final String PASSWORD = "synthetic-Temp-Pass-01";

    private String admin;

    @BeforeEach
    void signIn() throws Exception {
        admin = login(StaffRole.ADMINISTRATOR);
    }

    private static String suffix() {
        return UUID.randomUUID().toString().substring(0, 8);
    }

    private JsonNode create(String username, String role) throws Exception {
        return JSON.readTree(mvc.perform(post("/api/v1/staff-accounts").header(HttpHeaders.AUTHORIZATION, bearer(admin))
                .contentType(MediaType.APPLICATION_JSON).content(json(Map.of("username", username, "firstName", "Sentetik",
                    "lastName", "Personel", "role", role, "password", PASSWORD))))
            .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8));
    }

    private ResultActions rename(String token, JsonNode account, String username) throws Exception {
        Map<String, Object> changes = new HashMap<>(Map.of("firstName", "Sentetik", "lastName", "Personel",
            "role", account.get("role").asText(), "version", account.get("version").asLong()));
        if (username != null) {
            changes.put("username", username);
        }
        return mvc.perform(put("/api/v1/staff-accounts/" + account.get("id").asText()).header(HttpHeaders.AUTHORIZATION, bearer(token))
            .contentType(MediaType.APPLICATION_JSON).content(json(changes)));
    }

    private int signInStatus(String username) throws Exception {
        return mvc.perform(post("/api/v1/auth/login").contentType(MediaType.APPLICATION_JSON).content(loginJson(username, PASSWORD)))
            .andReturn().getResponse().getStatus();
    }

    /** Yeni adla giriş yapılır, eski ad çalışmaz; açık oturum geçerli kalır; değişiklik loglanır. */
    @Test
    void renamedStaffSignsInWithTheNewNameAndOpenSessionsStay() throws Exception {
        String oldName = "it.eski-" + suffix();
        String newName = "it.yeni-" + suffix();
        JsonNode account = create(oldName, "Nurse");
        String openSession = login(oldName, PASSWORD);

        // Türkçe klavyeyle büyük harf: "İ" de "i" sayılır.
        rename(admin, account, "  " + newName.toUpperCase(java.util.Locale.forLanguageTag("tr")) + " ").andExpect(status().isOk())
            .andExpect(jsonPath("$.username").value(newName)).andExpect(jsonPath("$.role").value("Nurse"));

        assertThat(signInStatus(newName)).isEqualTo(200);
        assertThat(signInStatus(oldName)).isEqualTo(401);
        mvc.perform(get("/api/v1/wards").header(HttpHeaders.AUTHORIZATION, bearer(openSession))).andExpect(status().isOk());
        assertThat(auditEventsSinceTestStart("RECORD_UPDATE")).filteredOn(event -> "USER_ACCOUNT".equals(event.entityType())
                && account.get("id").asText().equals(String.valueOf(event.entityId())))
            .singleElement().satisfies(event -> assertThat(event.details().get("changes").get("username").toString())
                .isEqualTo("[\"" + oldName + "\",\"" + newName + "\"]"));
    }

    @Test
    void takenInvalidAndOwnUsernamesAreHandled() throws Exception {
        String taken = "it.dolu-" + suffix();
        create(taken, "LabTechnician");
        JsonNode account = create("it.hedef-" + suffix(), "Nurse");

        rename(admin, account, taken.toUpperCase(java.util.Locale.ROOT)).andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.errors[0].field").value("username")).andExpect(jsonPath("$.errors[0].code").value("Unique"));
        rename(admin, account, "Geçersiz Ad!").andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.errors[0].code").value("Pattern"));
        rename(admin, account, "  ").andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.errors[0].code").value("NotBlank"));
        // Hesabın kendi adı (başka büyük/küçük harfle) dolu sayılmaz; ad verilmezse de değişmez.
        rename(admin, account, account.get("username").asText().toUpperCase(java.util.Locale.forLanguageTag("tr"))).andExpect(status().isOk())
            .andExpect(jsonPath("$.username").value(account.get("username").asText()));
        JsonNode current = JSON.readTree(mvc.perform(get("/api/v1/staff-accounts").header(HttpHeaders.AUTHORIZATION, bearer(admin)))
            .andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8));
        for (JsonNode row : current) {
            if (row.get("id").asText().equals(account.get("id").asText())) {
                rename(admin, row, null).andExpect(status().isOk()).andExpect(jsonPath("$.username").value(account.get("username").asText()));
            }
        }
    }

    /** Yönetici kendi adını değiştirebilir; oturumu ve rolü korunur. */
    @Test
    void administratorRenamesOwnAccountAndStaysSignedIn() throws Exception {
        String name = "it.yonetici-" + suffix();
        JsonNode self = create(name, "Administrator");
        String token = login(name, PASSWORD);
        String renamed = "it.yonetici2-" + suffix();

        rename(token, self, renamed).andExpect(status().isOk()).andExpect(jsonPath("$.username").value(renamed))
            .andExpect(jsonPath("$.role").value("Administrator"));
        mvc.perform(get("/api/v1/staff-accounts").header(HttpHeaders.AUTHORIZATION, bearer(token))).andExpect(status().isOk());
        assertThat(signInStatus(renamed)).isEqualTo(200);
    }

    /** Kullanıcı adını yalnızca Yönetici değiştirir: hesap yönetimi izni verilmiş başka bir rol 403 alır. */
    @Test
    void onlyTheAdministratorChangesUsernames() throws Exception {
        JsonNode account = create("it.korunan-" + suffix(), "Nurse");
        rename(login(StaffRole.NURSE), account, "it.x-" + suffix()).andExpect(status().isForbidden());

        mvc.perform(put("/api/v1/role-permissions/Receptionist/STAFF_ACCOUNT_MANAGE").header(HttpHeaders.AUTHORIZATION, bearer(admin)))
            .andExpect(status().isNoContent());
        try {
            String manager = login(StaffRole.RECEPTIONIST);
            rename(manager, account, "it.y-" + suffix()).andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("ACCESS_DENIED"));
            rename(manager, account, null).andExpect(status().isOk());
        } finally {
            mvc.perform(delete("/api/v1/role-permissions/Receptionist/STAFF_ACCOUNT_MANAGE")
                .header(HttpHeaders.AUTHORIZATION, bearer(admin))).andExpect(status().isNoContent());
        }
        assertThat(database().admin().sql("SELECT username FROM user_accounts WHERE id = ?")
            .param(UUID.fromString(account.get("id").asText())).query(String.class).single()).isEqualTo(account.get("username").asText());
    }
}
