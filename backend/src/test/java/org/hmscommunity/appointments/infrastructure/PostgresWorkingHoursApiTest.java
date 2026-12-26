package org.hmscommunity.appointments.infrastructure;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hmscommunity.testsupport.ApiTestSupport.bearer;
import static org.hmscommunity.testsupport.ApiTestSupport.json;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.stream.IntStream;
import org.hmscommunity.security.StaffRole;
import org.hmscommunity.testsupport.PostgresIntegrationTest;
import org.hmscommunity.testsupport.PostgresTestDatabase.Physician;
import org.hmscommunity.testsupport.RequiresPostgres;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.ResultActions;

/**
 * US-05 / US-11: hekimin haftalık çalışma saatlerinin yönetimi, gerçek PostgreSQL şeması (V6, V14) ile.
 */
@RequiresPostgres
class PostgresWorkingHoursApiTest extends PostgresIntegrationTest {

    private String admin;
    private Physician physician;

    @BeforeEach
    void setUp() throws Exception {
        admin = login(StaffRole.ADMINISTRATOR);
        physician = database().createPhysician();
    }

    @Test
    void scheduleIsReadSortedAndReplacedWithOnlyTheRealChangesAudited() throws Exception {
        mvc.perform(get(path()).header(HttpHeaders.AUTHORIZATION, bearer(admin)))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.ranges.length()").value(7))
            .andExpect(jsonPath("$.ranges[0].dayOfWeek").value(1))
            .andExpect(jsonPath("$.ranges[0].start").value("09:00"))
            .andExpect(jsonPath("$.ranges[0].end").value("17:00"));
        rememberStart();

        replace(List.of(range(3, "13:00", "17:00"), range(1, "09:00", "17:00"), range(3, "08:30", "12:00")))
            .andExpect(status().isOk())
            .andExpect(content().json("""
                {"ranges":[{"dayOfWeek":1,"start":"09:00","end":"17:00"},
                           {"dayOfWeek":3,"start":"08:30","end":"12:00"},
                           {"dayOfWeek":3,"start":"13:00","end":"17:00"}]}
                """, true));

        // Pazartesi aynı kaldı; altı gün silindi, Çarşamba için iki aralık eklendi.
        assertThat(auditEventsSinceTestStart("RECORD_DELETE")).hasSize(6)
            .allSatisfy(row -> assertThat(row.entityType()).isEqualTo("WORKING_HOURS"));
        assertThat(auditEventsSinceTestStart("RECORD_CREATE")).hasSize(2);
    }

    @Test
    void overlappingOrMisalignedRangesAreRejectedAndNothingChanges() throws Exception {
        replace(List.of(range(2, "09:00", "12:00"), range(2, "11:00", "14:00")))
            .andExpect(status().isBadRequest()).andExpect(jsonPath("$.errors[0].code").value("Overlap"));
        replace(List.of(range(2, "09:10", "12:00"))).andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.errors[0].field").value("ranges[0].start"));
        replace(List.of(range(8, "09:00", "12:00"))).andExpect(status().isBadRequest());
        replace(List.of(range(2, "12:00", "09:00"))).andExpect(status().isBadRequest());

        assertThat(database().admin().sql("SELECT count(*) FROM physician_working_hours WHERE staff_member_id = ?")
            .param(physician.staffMemberId()).query(Long.class).single()).isEqualTo(7);
    }

    @Test
    void databaseRejectsOverlapsEvenWithoutTheBackendCheck() {
        org.junit.jupiter.api.Assertions.assertThrows(Exception.class, () -> database().asAdministrator(
            "INSERT INTO physician_working_hours (staff_member_id, day_of_week, starts_at, ends_at) "
                + "VALUES (?, 1, time '16:00', time '18:00')", physician.staffMemberId()));
    }

    /** #192: aynı programı açan ikinci yönetici, birincinin kaydettiği saatleri fark etmeden silemez. */
    @Test
    void aScheduleChangedByAnotherAdministratorIsNotOverwritten() throws Exception {
        List<Map<String, Object>> opened = weekdays();
        List<Map<String, Object>> first = List.of(range(1, "08:00", "12:00"));
        List<Map<String, Object>> second = List.of(range(2, "10:00", "14:00"));

        replace(first, opened).andExpect(status().isOk());
        markAuditStart();
        replace(second, opened).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("CONCURRENT_UPDATE"));

        mvc.perform(get(path()).header(HttpHeaders.AUTHORIZATION, bearer(admin)))
            .andExpect(jsonPath("$.ranges.length()").value(1)).andExpect(jsonPath("$.ranges[0].start").value("08:00"));
        assertThat(auditEventsSinceTestStart()).noneMatch(row -> "WORKING_HOURS".equals(row.entityType()));
        // Yanıtı kaybolan kaydın yinelenmesi ve güncel programı okuyan kayıt kabul edilir.
        replace(first, opened).andExpect(status().isOk());
        replace(second, first).andExpect(status().isOk()).andExpect(jsonPath("$.ranges[0].dayOfWeek").value(2));
    }

    /** Karşılaştırma ve yazma tek adımdır: aynı anda gelen iki kayıttan yalnızca biri geçer. */
    @Test
    void ofTwoSimultaneousSavesOnlyOneSucceeds() throws Exception {
        List<Map<String, Object>> opened = weekdays();
        ExecutorService pool = Executors.newFixedThreadPool(2);
        try {
            for (int round = 0; round < 8; round++) {
                List<Map<String, Object>> base = opened;
                CountDownLatch start = new CountDownLatch(1);
                List<List<Map<String, Object>>> wanted = List.of(
                    List.of(range(1 + round % 7, "08:00", "12:00")), List.of(range(1 + round % 7, "13:00", "16:00")));
                List<Future<Integer>> results = wanted.stream().map(ranges -> pool.submit(() -> {
                    start.await();
                    return replace(ranges, base).andReturn().getResponse().getStatus();
                })).toList();
                start.countDown();

                List<Integer> statuses = List.of(results.get(0).get(), results.get(1).get());
                assertThat(statuses).containsExactlyInAnyOrder(200, 409);
                opened = wanted.get(statuses.indexOf(200));
                mvc.perform(get(path()).header(HttpHeaders.AUTHORIZATION, bearer(admin)))
                    .andExpect(content().json(json(Map.of("ranges", opened)), true));
            }
        } finally {
            pool.shutdownNow();
        }
    }

    @Test
    void emptyScheduleRemovesBookableSlots() throws Exception {
        replace(List.of()).andExpect(status().isOk()).andExpect(jsonPath("$.ranges").isEmpty());

        String receptionist = login(StaffRole.RECEPTIONIST);
        String tomorrow = java.time.LocalDate.now(java.time.ZoneId.of("Europe/Istanbul")).plusDays(1).toString();
        mvc.perform(get("/api/v1/appointments/available-slots").param("clinicianId", physician.staffMemberId().toString())
                .param("date", tomorrow).header(HttpHeaders.AUTHORIZATION, bearer(receptionist)))
            .andExpect(status().isOk()).andExpect(content().json("[]"));
    }

    @Test
    void onlyPhysiciansHaveWorkingHours() throws Exception {
        UUID receptionistStaff = database().admin().sql("SELECT staff_member_id FROM user_accounts WHERE id = ?")
            .param(database().accountId(StaffRole.RECEPTIONIST)).query(UUID.class).single();

        mvc.perform(get("/api/v1/staff/" + receptionistStaff + "/working-hours").header(HttpHeaders.AUTHORIZATION, bearer(admin)))
            .andExpect(status().isNotFound());
        mvc.perform(get("/api/v1/staff/" + UUID.randomUUID() + "/working-hours").header(HttpHeaders.AUTHORIZATION, bearer(admin)))
            .andExpect(status().isNotFound());
    }

    @ParameterizedTest
    @EnumSource(value = StaffRole.class, names = "ADMINISTRATOR", mode = EnumSource.Mode.EXCLUDE)
    void otherRolesCannotReadOrChangeWorkingHours(StaffRole role) throws Exception {
        String token = login(role);

        mvc.perform(get(path()).header(HttpHeaders.AUTHORIZATION, bearer(token))).andExpect(status().isForbidden());
        mvc.perform(put(path()).header(HttpHeaders.AUTHORIZATION, bearer(token)).contentType(MediaType.APPLICATION_JSON)
                .content(json(Map.of("ranges", List.of())))).andExpect(status().isForbidden());
    }

    private void rememberStart() {
        markAuditStart();
    }

    private ResultActions replace(List<Map<String, Object>> ranges) throws Exception {
        return mvc.perform(put(path()).header(HttpHeaders.AUTHORIZATION, bearer(admin))
            .contentType(MediaType.APPLICATION_JSON).content(json(Map.of("ranges", ranges))));
    }

    private ResultActions replace(List<Map<String, Object>> ranges, List<Map<String, Object>> expected) throws Exception {
        return mvc.perform(put(path()).header(HttpHeaders.AUTHORIZATION, bearer(admin)).contentType(MediaType.APPLICATION_JSON)
            .content(json(Map.of("ranges", ranges, "expectedRanges", expected))));
    }

    /** {@code createPhysician} her gün 09:00-17:00 kaydeder. */
    private static List<Map<String, Object>> weekdays() {
        return IntStream.rangeClosed(1, 7).mapToObj(day -> range(day, "09:00", "17:00")).toList();
    }

    private String path() {
        return "/api/v1/staff/" + physician.staffMemberId() + "/working-hours";
    }

    private static Map<String, Object> range(int day, String start, String end) {
        return Map.of("dayOfWeek", day, "start", start, "end", end);
    }
}
