package org.hmscommunity.security.audit;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.hmscommunity.testsupport.ApiTestSupport.bearer;
import static org.hmscommunity.testsupport.ApiTestSupport.json;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.util.Map;
import java.util.UUID;
import org.hmscommunity.common.persistence.PostgresErrors;
import org.hmscommunity.common.web.PermissionDeniedException;
import org.hmscommunity.patients.application.PatientRepository;
import org.hmscommunity.patients.domain.Patient;
import org.hmscommunity.security.StaffRole;
import org.hmscommunity.testsupport.PostgresAppointmentSupport;
import org.hmscommunity.testsupport.RequiresPostgres;
import org.hmscommunity.testsupport.SyntheticPatients;
import org.hmscommunity.testsupport.SyntheticStaff;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.dao.DataAccessException;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;

/** US-03 (#334): HTTP 403 audit events written through audit_record() in real PostgreSQL. */
@RequiresPostgres
class PostgresPermissionDeniedAuditTest extends PostgresAppointmentSupport {

    private static final int DENIED = 3;

    @Autowired PatientRepository patients;

    @Test
    void aRequestDeniedByTheHttpRulesIsOneDeniedEventWithUserRoleAndSession() throws Exception {
        String nurse = login(StaffRole.NURSE);
        markAuditStart();
        mvc.perform(get("/api/v1/audit-events").param("query", "secret-term-334").header(HttpHeaders.AUTHORIZATION, bearer(nurse)))
            .andExpect(status().isForbidden());

        assertThat(auditEventsSinceTestStart("PERMISSION_DENIED")).singleElement().satisfies(row -> {
            assertThat(row.result()).isEqualTo(DENIED);
            assertThat(row.actorId()).isEqualTo(database().accountId(StaffRole.NURSE));
            assertThat(row.actorRole()).isEqualTo("Nurse");
            assertThat(row.sessionId()).isNotNull();
            assertThat(row.entityType()).isNull();
            assertThat(row.details().get("method").asText()).isEqualTo("GET");
            assertThat(row.details().get("path").asText()).isEqualTo("/api/v1/audit-events");
            assertThat(row.details().get("missingPermission").asText()).isEqualTo("AUDIT_LOG_VIEW");
            assertThat(row.details().toString()).doesNotContain("secret-term-334").doesNotContain(nurse);
        });
    }

    @Test
    void aDatabaseDenialIsRecordedAndSurvivesTheRollbackOfTheDeniedWork() throws Exception {
        UUID encounterId = startEncounter(bookViaApi(slot(11, 0)));
        String other = login(otherPhysician);
        markAuditStart();
        mvc.perform(post("/api/v1/lab-orders").header(HttpHeaders.AUTHORIZATION, bearer(other))
                .contentType(MediaType.APPLICATION_JSON).content(json(Map.of("encounterId", encounterId.toString(), "testCode", "HGB"))))
            .andExpect(status().isForbidden()).andExpect(jsonPath("$.code").value("ACCESS_DENIED"));

        assertThat(auditEventsSinceTestStart("PERMISSION_DENIED")).singleElement().satisfies(row -> {
            assertThat(row.result()).isEqualTo(DENIED);
            assertThat(row.actorId()).isEqualTo(otherPhysician.accountId());
            assertThat(row.details().get("method").asText()).isEqualTo("POST");
            assertThat(row.details().get("path").asText()).isEqualTo("/api/v1/lab-orders");
            assertThat(row.details().get("reason").asText()).isEqualTo("NOT_ASSIGNED_PHYSICIAN");
            assertThat(row.details().toString()).doesNotContain(encounterId.toString());
        });
        assertThat(database().admin().sql("SELECT count(*) FROM lab_requests WHERE encounter_id = ?").param(encounterId)
            .query(Long.class).single()).isZero();
    }

    @Test
    void theMissingPermissionOfAnHa403IsKeptForTheAuditOnly() throws Exception {
        Patient patient = Patient.create(UUID.randomUUID(), SyntheticPatients.uniqueNationalId(), SyntheticPatients.mildDetails());
        assertThatThrownBy(() -> patients.insert(patient, signedIn(StaffRole.NURSE)))
            .isInstanceOfSatisfying(DataAccessException.class, failure ->
                assertThat(PostgresErrors.translate(failure)).hasValueSatisfying(api -> {
                    assertThat(api).isInstanceOfSatisfying(PermissionDeniedException.class, denied ->
                        assertThat(denied.missingPermission()).matches("^[A-Z][A-Z0-9_]+$"));
                    assertThat(api.code()).isEqualTo("ACCESS_DENIED");
                    assertThat(api.getMessage()).doesNotContain(((PermissionDeniedException) api).missingPermission());
                }));
    }

    @Test
    void allowedAndUnauthenticatedRequestsWriteNoDeniedEvent() throws Exception {
        String admin = login(StaffRole.ADMINISTRATOR);
        markAuditStart();
        mvc.perform(get("/api/v1/audit-events")).andExpect(status().isUnauthorized());
        mvc.perform(get("/api/v1/audit-events").header(HttpHeaders.AUTHORIZATION, bearer("not-a-token")))
            .andExpect(status().isUnauthorized());
        mvc.perform(get("/api/v1/audit-actions").header(HttpHeaders.AUTHORIZATION, bearer(admin))).andExpect(status().isOk());

        assertThat(auditEventsSinceTestStart("PERMISSION_DENIED")).isEmpty();
    }

    @Test
    void deniedEventsAreFoundByTheAuditLogFilters() throws Exception {
        String nurse = login(StaffRole.NURSE);
        mvc.perform(get("/api/v1/audit-events").header(HttpHeaders.AUTHORIZATION, bearer(nurse))).andExpect(status().isForbidden());

        mvc.perform(get("/api/v1/audit-events").param("action", "PERMISSION_DENIED").param("result", "DENIED")
                .param("username", SyntheticStaff.username(StaffRole.NURSE))
                .header(HttpHeaders.AUTHORIZATION, bearer(login(StaffRole.ADMINISTRATOR))))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.items[0].action").value("PERMISSION_DENIED"))
            .andExpect(jsonPath("$.items[0].result").value("DENIED"));
    }
}
