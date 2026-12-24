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
import java.util.Map;
import org.hmscommunity.security.StaffRole;
import org.hmscommunity.testsupport.InMemoryStaffAccountDirectory;
import org.hmscommunity.testsupport.InMemoryStaffSessionStore;
import org.hmscommunity.testsupport.SyntheticStaff;
import org.hmscommunity.testsupport.TestDoublesConfiguration;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.context.annotation.Import;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;

/** US-01 (#341): temporary password gate and own password change through the real filter chain. */
@SpringBootTest
@AutoConfigureMockMvc
@Import(TestDoublesConfiguration.class)
@ExtendWith(OutputCaptureExtension.class)
class OwnPasswordChangeApiTest {

    private static final ObjectMapper JSON = new ObjectMapper();
    private static final String TEMPORARY = "synthetic-Temp-Pass-01";
    private static final String CHOSEN = "synthetic-Chosen-Pass-02";

    @Autowired MockMvc mvc;
    @Autowired InMemoryStaffAccountDirectory accounts;
    @Autowired InMemoryStaffSessionStore sessions;

    /** The Spring context (and these doubles) is shared with other test classes: leave the synthetic passwords intact. */
    @BeforeEach
    @AfterEach
    void reset() {
        accounts.resetToSyntheticAccounts();
        sessions.reset();
    }

    private String login(String username, String password, boolean temporary) throws Exception {
        String body = mvc.perform(post("/api/v1/auth/login").contentType(MediaType.APPLICATION_JSON).content(loginJson(username, password)))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.passwordChangeRequired").value(temporary))
            .andReturn().getResponse().getContentAsString();
        assertThat(body).doesNotContain(password);
        return JSON.readTree(body).get("accessToken").asText();
    }

    private ResultActions change(String token, String current, String next) throws Exception {
        return mvc.perform(put("/api/v1/auth/password").header(HttpHeaders.AUTHORIZATION, bearer(token))
            .contentType(MediaType.APPLICATION_JSON).content(json(Map.of("currentPassword", current, "newPassword", next))));
    }

    @Test
    void temporaryPasswordAllowsOnlyTheChangeTheSessionAndLogout(CapturedOutput output) throws Exception {
        accounts.addWithTemporaryPassword("it.temp", TEMPORARY, StaffRole.RECEPTIONIST);
        String token = login("it.temp", TEMPORARY, true);

        mvc.perform(get("/api/v1/patients").param("name", "x").header(HttpHeaders.AUTHORIZATION, bearer(token)))
            .andExpect(status().isForbidden()).andExpect(jsonPath("$.code").value("PASSWORD_CHANGE_REQUIRED"));
        mvc.perform(get("/api/v1/not-a-route").header(HttpHeaders.AUTHORIZATION, bearer(token)))
            .andExpect(status().isForbidden()).andExpect(jsonPath("$.code").value("PASSWORD_CHANGE_REQUIRED"));
        mvc.perform(get("/api/v1/auth/session").header(HttpHeaders.AUTHORIZATION, bearer(token)))
            .andExpect(status().isOk()).andExpect(jsonPath("$.passwordChangeRequired").value(true));

        change(token, TEMPORARY, CHOSEN).andExpect(status().isNoContent());

        mvc.perform(get("/api/v1/auth/session").header(HttpHeaders.AUTHORIZATION, bearer(token)))
            .andExpect(status().isOk()).andExpect(jsonPath("$.passwordChangeRequired").value(false));
        assertThat(mvc.perform(get("/api/v1/patients").param("name", "x").header(HttpHeaders.AUTHORIZATION, bearer(token)))
            .andReturn().getResponse().getStatus()).isNotIn(401, 403);
        login("it.temp", CHOSEN, false);
        mvc.perform(post("/api/v1/auth/login").contentType(MediaType.APPLICATION_JSON).content(loginJson("it.temp", TEMPORARY)))
            .andExpect(status().isUnauthorized());
        assertThat(output.getAll()).doesNotContain(TEMPORARY).doesNotContain(CHOSEN);
    }

    @Test
    void logoutWorksWithATemporaryPassword() throws Exception {
        accounts.addWithTemporaryPassword("it.leave", TEMPORARY, StaffRole.NURSE);
        String token = login("it.leave", TEMPORARY, true);
        mvc.perform(post("/api/v1/auth/logout").header(HttpHeaders.AUTHORIZATION, bearer(token))).andExpect(status().isNoContent());
        change(token, TEMPORARY, CHOSEN).andExpect(status().isUnauthorized());
    }

    @Test
    void wrongCurrentPasswordAndRuleViolationsChangeNothing() throws Exception {
        String username = SyntheticStaff.username(StaffRole.PHYSICIAN);
        String token = login(username, SyntheticStaff.PASSWORD, false);

        change(token, "not-the-password", CHOSEN).andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.code").value("CURRENT_PASSWORD_INVALID"));
        change(token, SyntheticStaff.PASSWORD, "short-pass").andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.errors[0].field").value("newPassword")).andExpect(jsonPath("$.errors[0].code").value("Size"));
        change(token, SyntheticStaff.PASSWORD, "ş".repeat(37)).andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.errors[0].code").value("Size"));
        change(token, SyntheticStaff.PASSWORD, SyntheticStaff.PASSWORD).andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.errors[0].code").value("SameAsCurrent"));
        mvc.perform(put("/api/v1/auth/password").header(HttpHeaders.AUTHORIZATION, bearer(token))
                .contentType(MediaType.APPLICATION_JSON).content("{}"))
            .andExpect(status().isBadRequest());

        login(username, SyntheticStaff.PASSWORD, false);
    }

    @Test
    void voluntaryChangeKeepsThisSessionAndEndsTheOthers() throws Exception {
        String username = SyntheticStaff.username(StaffRole.LAB_TECHNICIAN);
        String other = login(username, SyntheticStaff.PASSWORD, false);
        String current = login(username, SyntheticStaff.PASSWORD, false);

        change(current, SyntheticStaff.PASSWORD, CHOSEN).andExpect(status().isNoContent());

        mvc.perform(get("/api/v1/auth/session").header(HttpHeaders.AUTHORIZATION, bearer(current))).andExpect(status().isOk());
        mvc.perform(get("/api/v1/auth/session").header(HttpHeaders.AUTHORIZATION, bearer(other))).andExpect(status().isUnauthorized());
    }

    @Test
    void everyRoleMayChangeItsOwnPasswordAndAnonymousMayNot() throws Exception {
        mvc.perform(put("/api/v1/auth/password").contentType(MediaType.APPLICATION_JSON).content("{}"))
            .andExpect(status().isUnauthorized());
        for (StaffRole role : StaffRole.values()) {
            String token = login(SyntheticStaff.username(role), SyntheticStaff.PASSWORD, false);
            change(token, "wrong-current-password", CHOSEN).andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("CURRENT_PASSWORD_INVALID"));
        }
    }
}
