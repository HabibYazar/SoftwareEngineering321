package org.hmscommunity.security.audit;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hmscommunity.testsupport.ApiTestSupport.bearer;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import org.hmscommunity.security.StaffRole;
import org.hmscommunity.testsupport.PostgresIntegrationTest;
import org.hmscommunity.testsupport.RequiresPostgres;
import org.hmscommunity.testsupport.SyntheticStaff;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;
import org.springframework.http.HttpHeaders;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

/**
 * US-04 (#154): denetim kayıtlarının {@code audit_search} üzerinden aranması, gerçek PostgreSQL şeması ile.
 */
@RequiresPostgres
class PostgresAuditLogApiTest extends PostgresIntegrationTest {

    private static final ObjectMapper JSON = new ObjectMapper();

    @Test
    void administratorFindsSignInsOfOneUserNewestFirst() throws Exception {
        login(StaffRole.RECEPTIONIST);
        login(StaffRole.RECEPTIONIST);
        String admin = login(StaffRole.ADMINISTRATOR);
        String today = LocalDate.now(ZoneId.of("Europe/Istanbul")).toString();

        JsonNode page = getJson(admin, get("/api/v1/audit-events")
            .param("username", SyntheticStaff.username(StaffRole.RECEPTIONIST).toUpperCase())
            .param("action", "LOGIN_SUCCESS").param("from", today).param("to", today).param("limit", "500"));

        assertThat(page.get("total").asLong()).isGreaterThanOrEqualTo(2);
        assertThat(page.get("limit").asInt()).isEqualTo(500);
        List<Instant> times = new ArrayList<>();
        page.get("items").forEach(event -> {
            assertThat(event.get("actor").asText()).isEqualTo(SyntheticStaff.username(StaffRole.RECEPTIONIST));
            assertThat(event.get("actorRole").asText()).isEqualTo("Receptionist");
            assertThat(event.get("action").asText()).isEqualTo("LOGIN_SUCCESS");
            assertThat(event.get("result").asText()).isEqualTo("SUCCESS");
            assertThat(event.has("details")).as("details are not listed").isFalse();
            times.add(Instant.parse(event.get("occurredAt").asText()));
        });
        assertThat(times).isSortedAccordingTo(Comparator.reverseOrder());

        // Türkçe klavyeyle büyük harf yazılan kullanıcı adı ("İ") da aynı hesabı bulur (#154).
        JsonNode turkish = getJson(admin, get("/api/v1/audit-events")
            .param("username", "TEST.RECEPTİONİST").param("action", "LOGIN_SUCCESS").param("from", today).param("to", today));
        assertThat(turkish.get("total").asLong()).isEqualTo(page.get("total").asLong());
    }

    @Test
    void everySearchIsItselfAudited() throws Exception {
        String admin = login(StaffRole.ADMINISTRATOR);

        getJson(admin, get("/api/v1/audit-events").param("action", "LOGOUT"));

        assertThat(auditEventsSinceTestStart("AUDIT_LOG_VIEWED")).singleElement().satisfies(row -> {
            assertThat(row.actorId()).isEqualTo(database().accountId(StaffRole.ADMINISTRATOR));
            assertThat(row.details().get("action").asText()).isEqualTo("LOGOUT");
        });
    }

    @Test
    void unknownUsernameReturnsAnEmptyPage() throws Exception {
        String admin = login(StaffRole.ADMINISTRATOR);

        JsonNode page = getJson(admin, get("/api/v1/audit-events").param("username", "no.such.user"));

        assertThat(page.get("items")).isEmpty();
        assertThat(page.get("total").asLong()).isZero();
    }

    @Test
    void invalidCriteriaAreRejectedWithFieldErrors() throws Exception {
        String admin = login(StaffRole.ADMINISTRATOR);

        mvc.perform(get("/api/v1/audit-events").param("action", "NOT_AN_ACTION").header(HttpHeaders.AUTHORIZATION, bearer(admin)))
            .andExpect(status().isBadRequest());
        mvc.perform(get("/api/v1/audit-events").param("from", "2026-12-10").param("to", "2026-12-01")
                .header(HttpHeaders.AUTHORIZATION, bearer(admin)))
            .andExpect(status().isBadRequest());
        mvc.perform(get("/api/v1/audit-events").param("limit", "501").header(HttpHeaders.AUTHORIZATION, bearer(admin)))
            .andExpect(status().isBadRequest());
        mvc.perform(get("/api/v1/audit-events").param("from", "12/01/2026").header(HttpHeaders.AUTHORIZATION, bearer(admin)))
            .andExpect(status().isBadRequest());
    }

    @Test
    void actionCatalogComesFromTheDatabase() throws Exception {
        JsonNode actions = getJson(login(StaffRole.ADMINISTRATOR), get("/api/v1/audit-actions"));

        assertThat((long) actions.size()).isEqualTo(database().admin().sql("SELECT count(*) FROM audit_actions")
            .query(Long.class).single());
        assertThat(actions.get(0).get("code").asText()).isEqualTo("LOGIN_SUCCESS");
        assertThat(actions.get(0).get("description").asText()).isEqualTo("Successful sign-in");
    }

    @ParameterizedTest
    @EnumSource(value = StaffRole.class, names = "ADMINISTRATOR", mode = EnumSource.Mode.EXCLUDE)
    void onlyAdministratorsCanReadTheAuditLog(StaffRole role) throws Exception {
        String token = login(role);

        mvc.perform(get("/api/v1/audit-events").header(HttpHeaders.AUTHORIZATION, bearer(token)))
            .andExpect(status().isForbidden());
        mvc.perform(get("/api/v1/audit-actions").header(HttpHeaders.AUTHORIZATION, bearer(token)))
            .andExpect(status().isForbidden());
    }

    private JsonNode getJson(String token, MockHttpServletRequestBuilder request) throws Exception {
        String body = mvc.perform(request.header(HttpHeaders.AUTHORIZATION, bearer(token)))
            .andExpect(status().isOk()).andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8);
        return JSON.readTree(body);
    }
}
