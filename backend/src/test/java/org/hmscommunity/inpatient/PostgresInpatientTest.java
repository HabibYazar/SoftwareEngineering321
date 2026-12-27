package org.hmscommunity.inpatient;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hmscommunity.testsupport.ApiTestSupport.bearer;
import static org.hmscommunity.testsupport.ApiTestSupport.json;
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
import org.hmscommunity.patients.application.PatientService;
import org.hmscommunity.security.StaffRole;
import org.hmscommunity.testsupport.PostgresAppointmentSupport;
import org.hmscommunity.testsupport.RequiresPostgres;
import org.hmscommunity.testsupport.SyntheticPatients;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

/**
 * US-22 (#168), US-24 (#315), US-23 (#299): doluluk, servis/yatak yönetimi, yatak durumu, temizlik, yatış ve taburcu,
 * gerçek PostgreSQL ve gerçek oturumlarla. Her test kendi servisini adı benzersiz olacak şekilde oluşturur.
 */
@RequiresPostgres
class PostgresInpatientTest extends PostgresAppointmentSupport {

    private static final ObjectMapper JSON = new ObjectMapper();
    /** #361 (FR-23.10): taburcu özeti zorunludur. */
    private static final Map<String, String> DISCHARGE = Map.of("dischargeSummary", "Sentetik taburcu özeti");

    @Autowired PatientService patientService;

    private String admin;
    private String nurse;
    private String cleaner;
    private String physicianToken;

    @BeforeEach
    void signIn() throws Exception {
        admin = login(StaffRole.ADMINISTRATOR);
        nurse = login(StaffRole.NURSE);
        cleaner = login(StaffRole.CLEANING_STAFF);
        physicianToken = login(physician);
    }

    private ResultActions call(MockHttpServletRequestBuilder request, String token, Object body) throws Exception {
        request.header(HttpHeaders.AUTHORIZATION, bearer(token));
        if (body != null) {
            request.contentType(MediaType.APPLICATION_JSON).content(json(body));
        }
        return mvc.perform(request);
    }

    private static JsonNode body(ResultActions result) throws Exception {
        return JSON.readTree(result.andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8));
    }

    private static String unique(String prefix) {
        return prefix + " " + UUID.randomUUID().toString().substring(0, 8);
    }

    private UUID ward(String name) throws Exception {
        return UUID.fromString(body(call(post("/api/v1/wards"), admin, Map.of("name", name))
            .andExpect(status().isCreated())).get("id").asText());
    }

    private UUID bed(UUID wardId, String label) throws Exception {
        return UUID.fromString(body(call(post("/api/v1/wards/" + wardId + "/beds"), admin, Map.of("label", label))
            .andExpect(status().isCreated())).get("id").asText());
    }

    private ResultActions setStatus(UUID bedId, String token, String status, String reason) throws Exception {
        Map<String, Object> change = new HashMap<>();
        change.put("status", status);
        if (reason != null) {
            change.put("statusReason", reason);
        }
        return call(put("/api/v1/beds/" + bedId + "/status"), token, change);
    }

    private ResultActions admit(UUID patient, UUID bedId, String token) throws Exception {
        // #361 (FR-23.10): yeni yatışta neden ve sorumlu hekim zorunludur.
        return call(post("/api/v1/admissions"), token, Map.of("patientId", patient.toString(), "bedId", bedId.toString(),
            "reason", "Sentetik yatış nedeni", "responsiblePhysicianId", physician.staffMemberId().toString()));
    }

    private String bedStatus(UUID bedId) {
        return database().admin().sql("SELECT status FROM hospital_beds WHERE id = ?").param(bedId).query(String.class).single();
    }

    private JsonNode wardInList(String token, UUID wardId, boolean includeClosed) throws Exception {
        for (JsonNode ward : body(call(get("/api/v1/wards").param("includeClosed", String.valueOf(includeClosed)), token, null)
                .andExpect(status().isOk()))) {
            if (ward.get("id").asText().equals(wardId.toString())) {
                return ward;
            }
        }
        return null;
    }

    private UUID anotherPatient() throws Exception {
        return patientService.register(SyntheticPatients.uniqueNationalId(), SyntheticPatients.mildDetails(), receptionist).id();
    }

    /** US-24: servis ve yatak ekleme, ad değiştirme, taşıma, silme; doğrulama ve önceki/sonraki değerlerle denetim. */
    @Test
    void administratorManagesWardsAndBeds() throws Exception {
        String name = unique("Sentetik Servis");
        UUID wardId = ward(name);
        UUID otherWard = ward(unique("Sentetik Servis"));
        call(post("/api/v1/wards"), admin, Map.of("name", name.toUpperCase(java.util.Locale.forLanguageTag("tr"))))
            .andExpect(status().isBadRequest()).andExpect(jsonPath("$.errors[0].field").value("name"))
            .andExpect(jsonPath("$.errors[0].code").value("Unique"));
        call(put("/api/v1/wards/" + wardId), admin, Map.of("name", name + " Yeni", "active", true))
            .andExpect(status().isOk()).andExpect(jsonPath("$.name").value(name + " Yeni"));

        UUID bedId = bed(wardId, "S-01");
        call(post("/api/v1/wards/" + wardId + "/beds"), admin, Map.of("label", "s-01")).andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.errors[0].code").value("Unique"));
        call(post("/api/v1/wards/" + wardId + "/beds"), admin, Map.of("label", "S-02", "status", "OUT_OF_SERVICE"))
            .andExpect(status().isBadRequest()).andExpect(jsonPath("$.errors[0].field").value("statusReason"));
        call(post("/api/v1/wards/" + wardId + "/beds"), admin, Map.of("label", "S-02", "status", "CLEANING"))
            .andExpect(status().isBadRequest()).andExpect(jsonPath("$.errors[0].field").value("status"));
        call(post("/api/v1/wards/" + wardId + "/beds"), admin,
                Map.of("label", "S-02", "status", "OUT_OF_SERVICE", "statusReason", "Sentetik arıza"))
            .andExpect(status().isCreated()).andExpect(jsonPath("$.status").value("OUT_OF_SERVICE"))
            .andExpect(jsonPath("$.statusReason").value("Sentetik arıza"));
        call(post("/api/v1/wards/" + UUID.randomUUID() + "/beds"), admin, Map.of("label", "X")).andExpect(status().isNotFound())
            .andExpect(jsonPath("$.code").value("WARD_NOT_FOUND"));

        JsonNode moved = body(call(put("/api/v1/beds/" + bedId), admin, Map.of("label", "D-01", "wardId", otherWard.toString(), "version", 0))
            .andExpect(status().isOk()));
        assertThat(moved.get("wardId").asText()).isEqualTo(otherWard.toString());
        call(put("/api/v1/beds/" + bedId), admin, Map.of("label", "D-02", "wardId", otherWard.toString(), "version", 0))
            .andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("CONCURRENT_UPDATE"));

        call(delete("/api/v1/beds/" + bedId), admin, null).andExpect(status().isNoContent());
        call(delete("/api/v1/beds/" + bedId), admin, null).andExpect(status().isNotFound()).andExpect(jsonPath("$.code").value("BED_NOT_FOUND"));

        assertThat(auditEventsSinceTestStart()).filteredOn(event -> "HOSPITAL_BED".equals(event.entityType())
                && bedId.equals(event.entityId()))
            .extracting(AuditRow::action).containsExactly("RECORD_CREATE", "RECORD_UPDATE", "RECORD_DELETE");
        assertThat(auditEventsSinceTestStart("RECORD_UPDATE")).filteredOn(event -> wardId.equals(event.entityId()))
            .singleElement().satisfies(event -> assertThat(event.details().get("changes").has("name")).isTrue());
        // Yönetim yalnızca Yönetici içindir.
        call(post("/api/v1/wards"), nurse, Map.of("name", unique("Sentetik"))).andExpect(status().isForbidden());
        call(delete("/api/v1/beds/" + UUID.randomUUID()), nurse, null).andExpect(status().isForbidden());
    }

    /** US-22 (#168): yataklar durum, gerekçe ve durum zamanıyla; servis başına durum sayıları listelenen yataklara eşit. */
    @Test
    void occupancyShowsStatusesReasonsAndCountsPerWard() throws Exception {
        UUID wardId = ward(unique("Sentetik Doluluk"));
        UUID available = bed(wardId, "A-1");
        UUID occupied = bed(wardId, "A-2");
        UUID cleaning = bed(wardId, "A-3");
        UUID broken = bed(wardId, "A-4");
        admit(patientId, occupied, nurse).andExpect(status().isCreated());
        setStatus(cleaning, nurse, "CLEANING", null).andExpect(status().isOk());
        setStatus(broken, nurse, "OUT_OF_SERVICE", "Sentetik bakım").andExpect(status().isOk());

        JsonNode ward = wardInList(login(StaffRole.RECEPTIONIST), wardId, false);
        assertThat(ward.get("total").asInt()).isEqualTo(4);
        assertThat(ward.get("active").asBoolean()).isTrue();
        assertThat(ward.get("statusCounts").toString())
            .isEqualTo("{\"AVAILABLE\":1,\"OCCUPIED\":1,\"CLEANING\":1,\"OUT_OF_SERVICE\":1}");
        Map<String, JsonNode> beds = new HashMap<>();
        ward.get("beds").forEach(bed -> beds.put(bed.get("id").asText(), bed));
        assertThat(beds.get(occupied.toString()).get("occupied").asBoolean()).isTrue();
        assertThat(beds.get(available.toString()).get("occupied").asBoolean()).isFalse();
        assertThat(beds.get(broken.toString()).get("statusReason").asText()).isEqualTo("Sentetik bakım");
        assertThat(beds.get(available.toString()).has("statusReason")).isFalse();
        beds.values().forEach(bed -> assertThat(bed.get("statusChangedAt").asText()).isNotBlank());

        // Kapalı servis doluluk listesinde yoktur; yalnızca yönetim listesinde etkin olmayan olarak görünür.
        UUID closed = ward(unique("Sentetik Kapalı"));
        call(put("/api/v1/wards/" + closed), admin, Map.of("name", unique("Sentetik Kapalı"), "active", false)).andExpect(status().isOk());
        assertThat(wardInList(nurse, closed, false)).isNull();
        assertThat(wardInList(admin, closed, true).get("active").asBoolean()).isFalse();
        call(get("/api/v1/wards").param("includeClosed", "true"), nurse, null).andExpect(status().isForbidden());
        call(get("/api/v1/wards"), cleaner, null).andExpect(status().isForbidden());
        call(get("/api/v1/wards"), login(StaffRole.LAB_TECHNICIAN), null).andExpect(status().isForbidden());
    }

    /** US-23 + US-24: hemşire yatırır, hekim taburcu eder, yatak temizliğe düşer, temizlik personeli müsait yapar. */
    @Test
    void admissionDischargeCleaningAndReadmission() throws Exception {
        UUID wardId = ward(unique("Sentetik Yatış"));
        UUID bedId = bed(wardId, "Y-1");
        UUID spare = bed(wardId, "Y-2");
        String receptionistToken2 = login(StaffRole.RECEPTIONIST);

        admit(patientId, bedId, receptionistToken2).andExpect(status().isForbidden());
        JsonNode admission = body(admit(patientId, bedId, nurse).andExpect(status().isCreated()));
        UUID admissionId = UUID.fromString(admission.get("id").asText());
        assertThat(admission.get("patientName").asText()).isEqualTo("Deneme Hastaoğlu");
        assertThat(admission.get("bedLabel").asText()).isEqualTo("Y-1");
        assertThat(admission.get("admittedBy").asText()).isNotBlank();
        assertThat(admission.has("dischargedAt")).isFalse();
        assertThat(bedStatus(bedId)).isEqualTo("OCCUPIED");

        JsonNode open = body(call(get("/api/v1/admissions"), receptionistToken2, null).andExpect(status().isOk()));
        assertThat(open.findValuesAsText("id")).contains(admissionId.toString());
        admit(patientId, spare, nurse).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("ADMISSION_STATE_CONFLICT"));
        admit(anotherPatient(), bedId, nurse).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("BED_NOT_AVAILABLE"));

        call(post("/api/v1/admissions/" + admissionId + "/discharge"), physicianToken, DISCHARGE).andExpect(status().isOk())
            .andExpect(jsonPath("$.dischargedAt").isNotEmpty()).andExpect(jsonPath("$.dischargedBy").isNotEmpty());
        assertThat(bedStatus(bedId)).isEqualTo("CLEANING");
        call(post("/api/v1/admissions/" + admissionId + "/discharge"), nurse, DISCHARGE).andExpect(status().isConflict())
            .andExpect(jsonPath("$.code").value("ADMISSION_STATE_CONFLICT"));
        admit(patientId, bedId, nurse).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("BED_NOT_AVAILABLE"));

        JsonNode worklist = body(call(get("/api/v1/beds/cleaning"), cleaner, null).andExpect(status().isOk()));
        assertThat(worklist.findValuesAsText("bedId")).contains(bedId.toString());
        setStatus(bedId, cleaner, "OUT_OF_SERVICE", "Sentetik").andExpect(status().isForbidden());
        setStatus(bedId, cleaner, "AVAILABLE", null).andExpect(status().isOk()).andExpect(jsonPath("$.status").value("AVAILABLE"));
        setStatus(spare, cleaner, "CLEANING", null).andExpect(status().isForbidden());
        call(get("/api/v1/beds/cleaning"), nurse, null).andExpect(status().isForbidden());

        admit(patientId, bedId, physicianToken).andExpect(status().isCreated());
        assertThat(auditEventsSinceTestStart()).filteredOn(event -> "ADMISSION".equals(event.entityType()))
            .extracting(AuditRow::action).containsExactly("RECORD_CREATE", "RECORD_UPDATE", "RECORD_CREATE");
        assertThat(auditEventsSinceTestStart("RECORD_VIEW")).filteredOn(event -> patientId.equals(event.entityId()))
            .anySatisfy(event -> assertThat(event.details().get("accessChannel").asText()).isEqualTo("ADMISSIONS"));
    }

    /** US-24: hastası yatan yatak elle değiştirilemez, taşınamaz, silinemez; servisi kapatılamaz; geçmişi olan yatak silinmez. */
    @Test
    void occupiedBedsAndWardsAreProtected() throws Exception {
        UUID wardId = ward(unique("Sentetik Koruma"));
        UUID otherWard = ward(unique("Sentetik Koruma"));
        UUID bedId = bed(wardId, "K-1");
        UUID free = bed(wardId, "K-2");
        UUID admissionId = UUID.fromString(body(admit(patientId, bedId, nurse).andExpect(status().isCreated())).get("id").asText());

        setStatus(bedId, nurse, "AVAILABLE", null).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("BED_STATUS_CONFLICT"));
        setStatus(free, nurse, "OCCUPIED", null).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("BED_STATUS_CONFLICT"));
        setStatus(free, nurse, "OUT_OF_SERVICE", " ").andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.errors[0].field").value("statusReason"));
        long version = body(call(get("/api/v1/wards"), admin, null)).findValues("beds").stream()
            .flatMap(beds -> java.util.stream.StreamSupport.stream(beds.spliterator(), false))
            .filter(bed -> bed.get("id").asText().equals(bedId.toString())).findFirst().orElseThrow().get("version").asLong();
        call(put("/api/v1/beds/" + bedId), admin, Map.of("label", "K-1", "wardId", otherWard.toString(), "version", version))
            .andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("BED_STATUS_CONFLICT"));
        call(delete("/api/v1/beds/" + bedId), admin, null).andExpect(status().isConflict())
            .andExpect(jsonPath("$.code").value("BED_STATUS_CONFLICT"));
        call(put("/api/v1/wards/" + wardId), admin, Map.of("name", unique("Sentetik Koruma"), "active", false))
            .andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("BED_STATUS_CONFLICT"));

        call(post("/api/v1/admissions/" + admissionId + "/discharge"), nurse, DISCHARGE).andExpect(status().isOk());
        call(delete("/api/v1/beds/" + bedId), admin, null).andExpect(status().isConflict())
            .andExpect(jsonPath("$.code").value("BED_HAS_HISTORY"));
        // Kapatılan servise yatış yapılamaz.
        call(put("/api/v1/wards/" + wardId), admin, Map.of("name", unique("Sentetik Koruma"), "active", false)).andExpect(status().isOk());
        admit(patientId, free, nurse).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("BED_NOT_AVAILABLE"));
    }

    @Test
    void invalidAdmissionsAreRejected() throws Exception {
        UUID wardId = ward(unique("Sentetik Doğrulama"));
        UUID bedId = bed(wardId, "V-1");
        // #361: neden ve sorumlu hekim de zorunlu olduğundan dört alan hatası döner.
        call(post("/api/v1/admissions"), nurse, Map.of()).andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.errors.length()").value(4));
        admit(UUID.randomUUID(), bedId, nurse).andExpect(status().isNotFound()).andExpect(jsonPath("$.code").value("PATIENT_NOT_FOUND"));
        admit(patientId, UUID.randomUUID(), nurse).andExpect(status().isNotFound()).andExpect(jsonPath("$.code").value("BED_NOT_FOUND"));
        call(post("/api/v1/admissions/" + UUID.randomUUID() + "/discharge"), nurse, DISCHARGE).andExpect(status().isNotFound())
            .andExpect(jsonPath("$.code").value("ADMISSION_NOT_FOUND"));
        assertThat(bedStatus(bedId)).isEqualTo("AVAILABLE");
    }

    /** #315: hemşirenin hasta görüntüleme izni yoktur; yatış formu için küçük arama ADMISSION_MANAGE ile açılır. */
    @Test
    void nursesFindPatientsForTheAdmissionForm() throws Exception {
        // Paylaşılan test veritabanında aynı adlı çok hasta olduğundan (arama 20 sonuçla sınırlı) soyadı benzersizdir.
        String lastName = "Aramaoğlu" + SyntheticPatients.uniqueToken();
        org.hmscommunity.patients.domain.PatientDetails base = SyntheticPatients.mildDetails();
        String nationalId = SyntheticPatients.uniqueNationalId();
        UUID patientId = patientService.register(nationalId, new org.hmscommunity.patients.domain.PatientDetails(
            base.firstName(), lastName, base.dateOfBirth(), base.gender(), base.phone(), base.address(),
            base.conditionLevel(), base.relativeInformation()), receptionist).id();
        mvc.perform(get("/api/v1/patients/" + patientId).header(HttpHeaders.AUTHORIZATION, bearer(nurse))).andExpect(status().isForbidden());

        call(get("/api/v1/admissions/patient-lookup").param("query", nationalId), nurse, null).andExpect(status().isOk())
            .andExpect(jsonPath("$.length()").value(1)).andExpect(jsonPath("$[0].id").value(patientId.toString()))
            .andExpect(jsonPath("$[0].fullName").value("Deneme " + lastName))
            .andExpect(jsonPath("$[0].dateOfBirth").value("1990-05-17"))
            .andExpect(jsonPath("$[0].nationalId").doesNotExist());
        call(get("/api/v1/admissions/patient-lookup").param("query", lastName.toUpperCase(java.util.Locale.forLanguageTag("tr"))),
                nurse, null).andExpect(status().isOk())
            .andExpect(jsonPath("$.length()").value(1)).andExpect(jsonPath("$[0].id").value(patientId.toString()));
        call(get("/api/v1/admissions/patient-lookup").param("query", "x"), nurse, null).andExpect(status().isBadRequest());
        call(get("/api/v1/admissions/patient-lookup").param("query", nationalId), login(StaffRole.RECEPTIONIST), null)
            .andExpect(status().isForbidden());
        assertThat(auditEventsSinceTestStart("RECORD_VIEW")).filteredOn(event -> patientId.equals(event.entityId()))
            .anySatisfy(event -> assertThat(event.details().get("accessChannel").asText()).isEqualTo("SEARCH_RESULT"));
    }
}
