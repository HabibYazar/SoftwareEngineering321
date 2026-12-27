package org.hmscommunity.security.audit;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hmscommunity.testsupport.ApiTestSupport.bearer;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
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
import java.util.UUID;
import org.hmscommunity.security.StaffRole;
import org.hmscommunity.testsupport.PostgresIntegrationTest;
import org.hmscommunity.testsupport.RequiresPostgres;
import org.hmscommunity.testsupport.SyntheticStaff;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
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

    @Test
    void filtersAreCombinedAndResultsCanBeSorted() throws Exception {
        login(StaffRole.NURSE);
        String admin = login(StaffRole.ADMINISTRATOR);
        String today = LocalDate.now(ZoneId.of("Europe/Istanbul")).toString();

        JsonNode page = getJson(admin, get("/api/v1/audit-events").param("role", "Nurse").param("module", "AUTH")
            .param("result", "SUCCESS").param("query", "test.nurse").param("from", today)
            .param("sort", "occurredAt,asc").param("limit", "20"));

        assertThat(page.get("items")).isNotEmpty();
        List<Instant> times = new ArrayList<>();
        page.get("items").forEach(event -> {
            assertThat(event.get("actorRole").asText()).isEqualTo("Nurse");
            assertThat(event.get("category").asText()).isEqualTo("AUTH");
            assertThat(event.get("result").asText()).isEqualTo("SUCCESS");
            assertThat(event.get("description").asText()).isNotBlank();
            times.add(Instant.parse(event.get("occurredAt").asText()));
        });
        assertThat(times).isSorted();
        assertThat(getJson(admin, get("/api/v1/audit-entity-types")).toString()).contains("\"PATIENT\"", "\"HOSPITAL_ROOM\"");
        for (String[] invalid : new String[][] {{"role", "Boss"}, {"module", "x"}, {"entityType", "x"}, {"result", "OK"},
                {"sort", "details,asc"}, {"query", "q".repeat(101)}}) {
            mvc.perform(get("/api/v1/audit-events").param(invalid[0], invalid[1]).header(HttpHeaders.AUTHORIZATION, bearer(admin)))
                .andExpect(status().isBadRequest());
        }
    }

    @Test
    void detailShowsChangesAndTheViewIsAudited() throws Exception {
        String admin = login(StaffRole.ADMINISTRATOR);
        UUID ward = createWard(admin, "Denetim ");
        long eventId = getJson(admin, get("/api/v1/audit-events").param("query", ward.toString())).get("items").get(0).get("id").asLong();

        JsonNode detail = getJson(admin, get("/api/v1/audit-events/" + eventId));

        assertThat(detail.get("entityId").asText()).isEqualTo(ward.toString());
        assertThat(detail.get("entityType").asText()).isEqualTo("HOSPITAL_WARD");
        assertThat(detail.get("changes").size() + detail.get("fields").size() + detail.get("information").size()).isPositive();
        assertThat(detail.has("details")).as("raw details are not returned").isFalse();
        assertThat(auditEventsSinceTestStart("AUDIT_LOG_VIEWED")).hasSize(2);
        mvc.perform(get("/api/v1/audit-events/999999999999").header(HttpHeaders.AUTHORIZATION, bearer(admin)))
            .andExpect(status().isNotFound());
    }

    @Test
    void exportContainsFilteredOrSelectedEventsAndIsAudited() throws Exception {
        String admin = login(StaffRole.ADMINISTRATOR);
        createWard(admin, "Dışa aktarma ");
        JsonNode page = getJson(admin, get("/api/v1/audit-events").param("entityType", "HOSPITAL_WARD").param("limit", "500"));

        JsonNode filtered = getJson(admin, get("/api/v1/audit-events/export").param("entityType", "HOSPITAL_WARD"));
        assertThat(filtered.get("count").asLong()).isEqualTo(page.get("total").asLong());
        assertThat(filtered.get("events").get(0).get("occurredAtLocal").asText()).endsWith("(UTC+03:00)");

        String selected = page.get("items").get(0).get("id").asText();
        JsonNode one = getJson(admin, get("/api/v1/audit-events/export").param("ids", selected).param("format", "json"));
        assertThat(one.get("count").asInt()).isEqualTo(1);
        assertThat(one.get("events").get(0).get("id").asText()).isEqualTo(selected);

        var response = mvc.perform(get("/api/v1/audit-events/export").param("format", "xlsx").param("entityType", "HOSPITAL_WARD")
            .header(HttpHeaders.AUTHORIZATION, bearer(admin))).andExpect(status().isOk()).andReturn().getResponse();
        assertThat(response.getContentType()).isEqualTo("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
        assertThat(response.getHeader(HttpHeaders.CONTENT_DISPOSITION)).matches("attachment; filename=\"audit-log-\\d{8}-\\d{6}\\.xlsx\"");
        assertThat(new String(response.getContentAsByteArray(), 0, 2, StandardCharsets.US_ASCII)).as("zip container").isEqualTo("PK");

        assertThat(auditEventsSinceTestStart("AUDIT_LOG_EXPORTED")).hasSize(3);
        mvc.perform(get("/api/v1/audit-events/export").param("format", "csv").header(HttpHeaders.AUTHORIZATION, bearer(admin)))
            .andExpect(status().isBadRequest());
    }

    /** #152: grafik sayıları, kaç olay olursa olsun tek okumadır ve tek AUDIT_LOG_VIEWED olayı bırakır. */
    @Test
    void activityCountsTheLastDayInOneAuditedRead() throws Exception {
        login(StaffRole.NURSE);
        String nurse = login(StaffRole.NURSE);
        mvc.perform(get("/api/v1/audit-events").header(HttpHeaders.AUTHORIZATION, bearer(nurse))).andExpect(status().isForbidden());
        String admin = login(StaffRole.ADMINISTRATOR);
        markAuditStart();

        JsonNode activity = getJson(admin, get("/api/v1/audit-events/activity"));

        assertThat(auditEventsSinceTestStart()).singleElement().satisfies(row -> {
            assertThat(row.action()).isEqualTo("AUDIT_LOG_VIEWED");
            assertThat(row.actorId()).isEqualTo(database().accountId(StaffRole.ADMINISTRATOR));
            assertThat(row.details().get("purpose").asText()).isEqualTo("ACTIVITY");
        });
        Instant from = Instant.parse(activity.get("from").asText());
        Instant to = Instant.parse(activity.get("to").asText());
        assertThat(java.time.Duration.between(from, to)).isEqualTo(java.time.Duration.ofHours(24));
        for (String[] result : new String[][] {{"SUCCESS", "1"}, {"FAILURE", "2"}, {"DENIED", "3"}}) {
            long counted = 0;
            for (JsonNode row : activity.get("counts")) {
                assertThat(Instant.parse(row.get("hour").asText()).getEpochSecond() % 3600).isZero();
                assertThat(row.size()).as("only hour, result and count").isEqualTo(3);
                counted += result[0].equals(row.get("result").asText()) ? row.get("count").asLong() : 0;
            }
            assertThat(counted).as(result[0]).isEqualTo(database().admin().sql(
                    "SELECT count(*) FROM audit_log WHERE occurred_at >= ? AND occurred_at < ? AND result = ?")
                .params(from.atOffset(java.time.ZoneOffset.UTC), to.atOffset(java.time.ZoneOffset.UTC), Integer.parseInt(result[1]))
                .query(Long.class).single());
        }
        assertThat(activity.toString()).contains("DENIED").doesNotContain("test.");
    }

    private UUID createWard(String admin, String prefix) throws Exception {
        String body = mvc.perform(post("/api/v1/wards").header(HttpHeaders.AUTHORIZATION, bearer(admin)).contentType(MediaType.APPLICATION_JSON)
                .content("{\"name\":\"" + prefix + UUID.randomUUID().toString().substring(0, 8) + "\"}"))
            .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8);
        return UUID.fromString(JSON.readTree(body).get("id").asText());
    }

    @ParameterizedTest
    @EnumSource(value = StaffRole.class, names = "ADMINISTRATOR", mode = EnumSource.Mode.EXCLUDE)
    void onlyAdministratorsCanReadTheAuditLog(StaffRole role) throws Exception {
        String token = login(role);

        mvc.perform(get("/api/v1/audit-events").header(HttpHeaders.AUTHORIZATION, bearer(token)))
            .andExpect(status().isForbidden());
        for (String path : List.of("/api/v1/audit-actions", "/api/v1/audit-entity-types", "/api/v1/audit-events/1",
                "/api/v1/audit-events/export", "/api/v1/audit-events/activity")) {
            mvc.perform(get(path).header(HttpHeaders.AUTHORIZATION, bearer(token))).andExpect(status().isForbidden());
        }
    }

    private JsonNode getJson(String token, MockHttpServletRequestBuilder request) throws Exception {
        String body = mvc.perform(request.header(HttpHeaders.AUTHORIZATION, bearer(token)))
            .andExpect(status().isOk()).andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8);
        return JSON.readTree(body);
    }
}
