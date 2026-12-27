package org.hmscommunity.security.authentication;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hmscommunity.testsupport.ApiTestSupport.bearer;
import static org.hmscommunity.testsupport.ApiTestSupport.json;
import static org.hmscommunity.testsupport.ApiTestSupport.loginJson;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.nio.charset.StandardCharsets;
import java.util.Map;
import java.util.UUID;
import org.hmscommunity.security.StaffRole;
import org.hmscommunity.testsupport.PostgresIntegrationTest;
import org.hmscommunity.testsupport.RequiresPostgres;
import org.hmscommunity.testsupport.SyntheticStaff;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.ResultActions;

/** US-01 (#341): own password change and the temporary-password gate against real PostgreSQL (V1, V2). */
@RequiresPostgres
class PostgresOwnPasswordChangeTest extends PostgresIntegrationTest {

    private static final ObjectMapper JSON = new ObjectMapper();
    private static final String TEMPORARY = "synthetic-Temp-Pass-01";
    private static final String CHOSEN = "synthetic-Chosen-Pass-02";

    private String admin;

    @BeforeEach
    void signIn() throws Exception {
        admin = login(StaffRole.ADMINISTRATOR);
    }

    private String createAccount(String role) throws Exception {
        String username = "it.pw-" + UUID.randomUUID().toString().substring(0, 8);
        mvc.perform(post("/api/v1/staff-accounts").header(HttpHeaders.AUTHORIZATION, bearer(admin)).contentType(MediaType.APPLICATION_JSON)
                .content(json(Map.of("username", username, "firstName", "Sentetik", "lastName", "Personel", "role", role,
                    "password", TEMPORARY))))
            .andExpect(status().isCreated());
        return username;
    }

    private UUID accountId(String username) {
        return database().admin().sql("SELECT id FROM user_accounts WHERE username = ?").param(username).query(UUID.class).single();
    }

    private boolean marked(String username) {
        return database().admin().sql("SELECT must_change_password FROM user_accounts WHERE username = ?").param(username)
            .query(Boolean.class).single();
    }

    private String signIn(String username, String password, boolean temporary) throws Exception {
        String body = mvc.perform(post("/api/v1/auth/login").contentType(MediaType.APPLICATION_JSON).content(loginJson(username, password)))
            .andExpect(status().isOk()).andExpect(jsonPath("$.passwordChangeRequired").value(temporary))
            .andReturn().getResponse().getContentAsString();
        return JSON.readTree(body).get("accessToken").asText();
    }

    private ResultActions change(String token, String current, String next) throws Exception {
        return mvc.perform(put("/api/v1/auth/password").header(HttpHeaders.AUTHORIZATION, bearer(token))
            .contentType(MediaType.APPLICATION_JSON).content(json(Map.of("currentPassword", current, "newPassword", next))));
    }

    private ResultActions wards(String token) throws Exception {
        return mvc.perform(get("/api/v1/wards").header(HttpHeaders.AUTHORIZATION, bearer(token)));
    }

    @Test
    void newAccountMustChangeItsTemporaryPasswordBeforeAnyOtherOperation() throws Exception {
        String username = createAccount("Nurse");
        String token = signIn(username, TEMPORARY, true);

        wards(token).andExpect(status().isForbidden()).andExpect(jsonPath("$.code").value("PASSWORD_CHANGE_REQUIRED"));
        mvc.perform(get("/api/v1/auth/session").header(HttpHeaders.AUTHORIZATION, bearer(token)))
            .andExpect(status().isOk()).andExpect(jsonPath("$.passwordChangeRequired").value(true));

        change(token, TEMPORARY, CHOSEN).andExpect(status().isNoContent());

        assertThat(marked(username)).isFalse();
        wards(token).andExpect(status().isOk());
        signIn(username, CHOSEN, false);
        assertThat(auditEventsSinceTestStart("ACCOUNT_PASSWORD_CHANGED")).singleElement().satisfies(event -> {
            assertThat(event.entityId()).isEqualTo(accountId(username));
            assertThat(String.valueOf(event.details())).doesNotContain(TEMPORARY).doesNotContain(CHOSEN).doesNotContain("$2a$");
        });
        assertThat(auditEventsSinceTestStart().toString()).doesNotContain(TEMPORARY).doesNotContain(CHOSEN);
    }

    @Test
    void resetAccountIsMarkedAgain() throws Exception {
        String username = createAccount("Receptionist");
        change(signIn(username, TEMPORARY, true), TEMPORARY, CHOSEN).andExpect(status().isNoContent());
        assertThat(marked(username)).isFalse();

        mvc.perform(put("/api/v1/staff-accounts/" + accountId(username) + "/password").header(HttpHeaders.AUTHORIZATION, bearer(admin))
                .contentType(MediaType.APPLICATION_JSON).content(json(Map.of("password", "synthetic-Reset-Pass-03"))))
            .andExpect(status().isNoContent());

        assertThat(marked(username)).isTrue();
        String token = signIn(username, "synthetic-Reset-Pass-03", true);
        mvc.perform(get("/api/v1/patients").param("name", "x").header(HttpHeaders.AUTHORIZATION, bearer(token)))
            .andExpect(status().isForbidden()).andExpect(jsonPath("$.code").value("PASSWORD_CHANGE_REQUIRED"));
    }

    @Test
    void wrongCurrentPasswordChangesNothing() throws Exception {
        String username = createAccount("LabTechnician");
        String token = signIn(username, TEMPORARY, true);
        String hashBefore = database().admin().sql("SELECT password_hash FROM user_accounts WHERE username = ?")
            .param(username).query(String.class).single();

        change(token, "not-the-current-password", CHOSEN).andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.code").value("CURRENT_PASSWORD_INVALID"));
        change(token, TEMPORARY, "too-short").andExpect(status().isBadRequest());
        change(token, TEMPORARY, TEMPORARY).andExpect(status().isBadRequest());

        assertThat(database().admin().sql("SELECT password_hash FROM user_accounts WHERE username = ?")
            .param(username).query(String.class).single()).isEqualTo(hashBefore);
        assertThat(marked(username)).isTrue();
        assertThat(auditEventsSinceTestStart("ACCOUNT_PASSWORD_CHANGED")).isEmpty();
    }

    @Test
    void voluntaryChangeEndsTheAccountsOtherSessionsOnly() throws Exception {
        String username = createAccount("Physician");
        change(signIn(username, TEMPORARY, true), TEMPORARY, CHOSEN).andExpect(status().isNoContent());
        String other = signIn(username, CHOSEN, false);
        String current = signIn(username, CHOSEN, false);
        String unrelated = login(StaffRole.NURSE);

        change(current, CHOSEN, "synthetic-Next-Pass-04").andExpect(status().isNoContent());

        mvc.perform(get("/api/v1/auth/session").header(HttpHeaders.AUTHORIZATION, bearer(current))).andExpect(status().isOk());
        mvc.perform(get("/api/v1/auth/session").header(HttpHeaders.AUTHORIZATION, bearer(other))).andExpect(status().isUnauthorized());
        wards(unrelated).andExpect(status().isOk());
        assertThat(database().admin().sql("""
                SELECT count(*) FROM auth_sessions s JOIN user_accounts a ON a.id = s.user_account_id
                WHERE a.username = ? AND s.revoked_at IS NULL""").param(username).query(Long.class).single()).isEqualTo(1);
    }

    @Test
    void demoAndSyntheticAccountsAreNotMarked() throws Exception {
        for (StaffRole role : StaffRole.values()) {
            signIn(SyntheticStaff.username(role), SyntheticStaff.PASSWORD, false);
        }
        assertThat(database().admin().sql("SELECT count(*) FROM user_accounts WHERE username LIKE '%.demo' AND must_change_password")
            .query(Long.class).single()).isZero();
    }

    @Test
    void responsesNeverContainPasswords() throws Exception {
        String username = createAccount("Nurse");
        String token = signIn(username, TEMPORARY, true);
        String failure = change(token, "wrong-current-pass", CHOSEN).andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8);
        assertThat(failure).doesNotContain("wrong-current-pass").doesNotContain(CHOSEN);
        assertThat(change(token, TEMPORARY, CHOSEN).andReturn().getResponse().getContentAsString()).isEmpty();
    }
}
