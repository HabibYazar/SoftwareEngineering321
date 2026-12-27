package org.hmscommunity.security.audit;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hmscommunity.testsupport.ApiTestSupport.bearer;
import static org.hmscommunity.testsupport.ApiTestSupport.loginAs;
import static org.hmscommunity.testsupport.ApiTestSupport.loginJson;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.util.List;
import java.util.Map;
import org.hmscommunity.security.StaffRole;
import org.hmscommunity.testsupport.InMemoryStaffAccountDirectory;
import org.hmscommunity.testsupport.InMemoryStaffSessionStore;
import org.hmscommunity.testsupport.RecordingAuditEventStore;
import org.hmscommunity.testsupport.TestDoublesConfiguration;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;

/** US-03 (#334): every HTTP 403 to a signed-in user is one PERMISSION_DENIED event; 401 and allowed requests none. */
@SpringBootTest
@AutoConfigureMockMvc
@Import(TestDoublesConfiguration.class)
class PermissionDeniedAuditApiTest {

    @Autowired MockMvc mvc;
    @Autowired RecordingAuditEventStore audit;
    @Autowired InMemoryStaffAccountDirectory accounts;
    @Autowired InMemoryStaffSessionStore sessions;

    @BeforeEach
    @AfterEach
    void reset() {
        audit.clear();
        accounts.resetToSyntheticAccounts();
        sessions.reset();
    }

    private List<AuditEvent> denied() {
        return audit.events(AuditAction.PERMISSION_DENIED);
    }

    @Test
    void aDeniedRequestIsRecordedOnceWithTheMissingPermissionAndNoQueryString() throws Exception {
        String nurse = loginAs(mvc, StaffRole.NURSE);
        mvc.perform(get("/api/v1/audit-events").param("query", "secret-term-123").header(HttpHeaders.AUTHORIZATION, bearer(nurse)))
            .andExpect(status().isForbidden()).andExpect(jsonPath("$.code").value("ACCESS_DENIED"));

        assertThat(denied()).singleElement().satisfies(event -> {
            assertThat(event.result()).isEqualTo(AuditEvent.Result.DENIED);
            assertThat(event.actor().role()).isEqualTo(StaffRole.NURSE);
            assertThat(event.actor().sessionId()).isNotNull();
            assertThat(event.resourceType()).isNull();
            assertThat(event.details()).isEqualTo(Map.of("method", "GET", "path", "/api/v1/audit-events",
                "missingPermission", "AUDIT_LOG_VIEW"));
        });
        assertThat(audit.events().toString()).doesNotContain("secret-term-123").doesNotContain(nurse);
    }

    @Test
    void aRouteDeniedToEveryoneIsRecordedWithoutAPermission() throws Exception {
        String admin = loginAs(mvc, StaffRole.ADMINISTRATOR);
        mvc.perform(get("/api/v1/not-a-declared-route").header(HttpHeaders.AUTHORIZATION, bearer(admin)))
            .andExpect(status().isForbidden());

        assertThat(denied()).singleElement().satisfies(event ->
            assertThat(event.details()).isEqualTo(Map.of("method", "GET", "path", "/api/v1/not-a-declared-route")));
    }

    @Test
    void unauthenticatedAndAllowedRequestsAreNotRecorded() throws Exception {
        mvc.perform(get("/api/v1/audit-events")).andExpect(status().isUnauthorized());
        mvc.perform(get("/api/v1/audit-events").header(HttpHeaders.AUTHORIZATION, bearer("not-a-token")))
            .andExpect(status().isUnauthorized());
        mvc.perform(post("/api/v1/auth/login").contentType(MediaType.APPLICATION_JSON).content(loginJson("nobody", "wrong-password")))
            .andExpect(status().isUnauthorized());
        String admin = loginAs(mvc, StaffRole.ADMINISTRATOR);
        mvc.perform(get("/api/v1/auth/session").header(HttpHeaders.AUTHORIZATION, bearer(admin))).andExpect(status().isOk());

        assertThat(denied()).isEmpty();
    }

    @Test
    void theTemporaryPasswordGateIsRecordedWithItsReason() throws Exception {
        accounts.addWithTemporaryPassword("it.audit.temp", "synthetic-Temp-Pass-01", StaffRole.RECEPTIONIST);
        String body = mvc.perform(post("/api/v1/auth/login").contentType(MediaType.APPLICATION_JSON)
                .content(loginJson("it.audit.temp", "synthetic-Temp-Pass-01")))
            .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        String token = new ObjectMapper().readTree(body).get("accessToken").asText();

        mvc.perform(get("/api/v1/patients").param("name", "x").header(HttpHeaders.AUTHORIZATION, bearer(token)))
            .andExpect(status().isForbidden()).andExpect(jsonPath("$.code").value("PASSWORD_CHANGE_REQUIRED"));

        assertThat(denied()).singleElement().satisfies(event -> {
            assertThat(event.details()).containsEntry("reason", "PASSWORD_CHANGE_REQUIRED")
                .containsEntry("path", "/api/v1/patients").doesNotContainKey("missingPermission");
            assertThat(event.details().toString()).doesNotContain("synthetic-Temp-Pass-01");
        });
    }

    @Test
    void aFailingAuditStoreDoesNotChangeThe403() throws Exception {
        String nurse = loginAs(mvc, StaffRole.NURSE);
        audit.failWith(new IllegalStateException("synthetic store outage"));
        mvc.perform(get("/api/v1/audit-events").header(HttpHeaders.AUTHORIZATION, bearer(nurse)))
            .andExpect(status().isForbidden()).andExpect(jsonPath("$.code").value("ACCESS_DENIED"));
    }
}
