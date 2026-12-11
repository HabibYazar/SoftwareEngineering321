package org.hmscommunity.outpatient;

import static org.hmscommunity.testsupport.ApiTestSupport.bearer;
import static org.hmscommunity.testsupport.ApiTestSupport.json;
import static org.hmscommunity.testsupport.ApiTestSupport.loginAs;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.time.Instant;
import java.util.Map;
import java.util.UUID;
import org.hmscommunity.patients.domain.Patient;
import org.hmscommunity.records.domain.ClinicalNote;
import org.hmscommunity.security.StaffRole;
import org.hmscommunity.testsupport.InMemoryClinicalNotes;
import org.hmscommunity.testsupport.InMemoryEncounters;
import org.hmscommunity.testsupport.InMemoryPatientRepository;
import org.hmscommunity.testsupport.SyntheticPatients;
import org.hmscommunity.testsupport.TestDoublesConfiguration;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;

/** US-15 (#108) ve US-18 (#141) uç noktalarının HTTP doğrulama ve yanıt sözleşmesi. */
@SpringBootTest
@AutoConfigureMockMvc
@Import(TestDoublesConfiguration.class)
class EncounterApiTest {

    @Autowired MockMvc mvc;
    @Autowired InMemoryPatientRepository patients;
    @Autowired InMemoryEncounters encounters;
    @Autowired InMemoryClinicalNotes notes;

    private UUID patientId;
    private String physicianToken;
    private String adminToken;

    @BeforeEach
    void setUp() throws Exception {
        Patient patient = Patient.create(UUID.randomUUID(), SyntheticPatients.uniqueNationalId(),
            SyntheticPatients.mildDetails());
        patients.insert(patient, null);
        patientId = patient.id();
        physicianToken = loginAs(mvc, StaffRole.PHYSICIAN);
        adminToken = loginAs(mvc, StaffRole.ADMINISTRATOR);
    }

    @Test
    void startEncounterRequiresAppointmentId() throws Exception {
        mvc.perform(post("/api/v1/encounters")
                .header(HttpHeaders.AUTHORIZATION, bearer(physicianToken))
                .contentType(MediaType.APPLICATION_JSON)
                .content("{}"))
            .andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.code").value("VALIDATION_FAILED"));
    }

    @Test
    void completeEncounterRequiresCompletedStatus() throws Exception {
        mvc.perform(patch("/api/v1/encounters/" + UUID.randomUUID())
                .header(HttpHeaders.AUTHORIZATION, bearer(physicianToken))
                .contentType(MediaType.APPLICATION_JSON)
                .content(json(Map.of("status", "IN_EXAMINATION"))))
            .andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.code").value("VALIDATION_FAILED"));
    }

    @Test
    void patientExaminationsEndpointReturnsReverseChronologicalHistoryForPhysicianAndAdmin() throws Exception {
        UUID clinicianId = UUID.randomUUID();
        Encounter older = encounters.start(UUID.randomUUID(), patientId, clinicianId,
            Instant.parse("2026-12-01T09:00:00Z"), null);
        notes.save(new ClinicalNote(older.id(), patientId, "Baş ağrısı", "Normal", "Migren", "G43", null), null);
        encounters.complete(older.id(), Instant.parse("2026-12-01T09:15:00Z"), null);

        Encounter newer = encounters.start(UUID.randomUUID(), patientId, clinicianId,
            Instant.parse("2026-12-10T09:00:00Z"), null);

        for (String token : new String[] {physicianToken, adminToken}) {
            mvc.perform(get("/api/v1/patients/" + patientId + "/examinations")
                    .header(HttpHeaders.AUTHORIZATION, bearer(token)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(2))
                .andExpect(jsonPath("$[0].encounterId").value(newer.id().toString()))
                .andExpect(jsonPath("$[0].status").value("IN_EXAMINATION"))
                .andExpect(jsonPath("$[0].hasClinicalNote").value(false))
                .andExpect(jsonPath("$[1].encounterId").value(older.id().toString()))
                .andExpect(jsonPath("$[1].status").value("COMPLETED"))
                .andExpect(jsonPath("$[1].diagnosis").value("Migren"))
                .andExpect(jsonPath("$[1].icd10Code").value("G43"))
                .andExpect(jsonPath("$[1].hasClinicalNote").value(true));
        }
    }

    @Test
    void patientExaminationsReturns404ForUnknownPatient() throws Exception {
        mvc.perform(get("/api/v1/patients/" + UUID.randomUUID() + "/examinations")
                .header(HttpHeaders.AUTHORIZATION, bearer(physicianToken)))
            .andExpect(status().isNotFound())
            .andExpect(jsonPath("$.code").value("PATIENT_NOT_FOUND"));
    }
}
