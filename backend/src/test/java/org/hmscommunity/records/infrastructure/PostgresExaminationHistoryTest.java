package org.hmscommunity.records.infrastructure;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hmscommunity.testsupport.ApiTestSupport.bearer;
import static org.hmscommunity.testsupport.ApiTestSupport.json;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.util.Map;
import java.util.UUID;
import org.hmscommunity.security.StaffRole;
import org.hmscommunity.testsupport.PostgresAppointmentSupport;
import org.hmscommunity.testsupport.RequiresPostgres;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;

/** US-18 (#141): hastanın geçmiş muayenelerini en yeniden eskiye listeleme, gerçek PostgreSQL ile. */
@RequiresPostgres
class PostgresExaminationHistoryTest extends PostgresAppointmentSupport {

    private String physicianToken;
    private String adminToken;

    @BeforeEach
    void logInActors() throws Exception {
        physicianToken = login(physician);
        adminToken = login(StaffRole.ADMINISTRATOR);
    }

    @Test
    void examinationsAreReturnedNewestFirstWithPhysicianAndDiagnosis() throws Exception {
        UUID firstAppointment = bookViaApi(slot(9, 0));
        UUID firstEncounter = startEncounter(firstAppointment);
        mvc.perform(put("/api/v1/encounters/" + firstEncounter + "/clinical-note")
                .header(HttpHeaders.AUTHORIZATION, bearer(physicianToken))
                .contentType(MediaType.APPLICATION_JSON)
                .content(json(Map.of("complaint", "Öksürük", "findings", "Normal", "icd10Code", "I10"))))
            .andExpect(status().isOk());
        completeEncounter(firstAppointment, firstEncounter);

        UUID secondAppointment = bookViaApi(slot(9, 15));
        UUID secondEncounter = startEncounter(secondAppointment);

        for (String token : new String[] {physicianToken, adminToken}) {
            mvc.perform(get("/api/v1/patients/" + patientId + "/examinations")
                    .header(HttpHeaders.AUTHORIZATION, bearer(token)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(2))
                .andExpect(jsonPath("$[0].encounterId").value(secondEncounter.toString()))
                .andExpect(jsonPath("$[0].status").value("IN_EXAMINATION"))
                .andExpect(jsonPath("$[0].hasClinicalNote").value(false))
                .andExpect(jsonPath("$[1].encounterId").value(firstEncounter.toString()))
                .andExpect(jsonPath("$[1].status").value("COMPLETED"))
                .andExpect(jsonPath("$[1].icd10Code").value("I10"))
                .andExpect(jsonPath("$[1].hasClinicalNote").value(true))
                .andExpect(jsonPath("$[1].physicianName").isNotEmpty());
        }

        long auditedViews = database().admin().sql("""
                SELECT count(*)
                FROM audit_log l
                JOIN audit_actions a ON a.id = l.action_id
                JOIN audit_entity_types e ON e.id = l.entity_type_id
                WHERE l.entity_id = ? AND a.code = 'RECORD_VIEW' AND e.code = 'MEDICAL_RECORD'
                  AND l.details ->> 'section' = 'EXAMINATIONS'
                """)
            .param(patientId)
            .query(Long.class)
            .single();
        assertThat(auditedViews).isEqualTo(2);
    }

    @Test
    void nonClinicalRolesCannotReadExaminations() throws Exception {
        mvc.perform(get("/api/v1/patients/" + patientId + "/examinations")
                .header(HttpHeaders.AUTHORIZATION, bearer(receptionistToken)))
            .andExpect(status().isForbidden())
            .andExpect(jsonPath("$.code").value("ACCESS_DENIED"));
    }
}
