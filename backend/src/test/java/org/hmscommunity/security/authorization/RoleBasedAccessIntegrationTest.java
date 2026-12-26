package org.hmscommunity.security.authorization;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hmscommunity.testsupport.ApiTestSupport.bearer;
import static org.hmscommunity.testsupport.ApiTestSupport.loginAs;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.util.Arrays;
import java.util.EnumSet;
import java.util.Set;
import java.util.function.Supplier;
import java.util.stream.Stream;
import org.hmscommunity.security.StaffRole;
import org.hmscommunity.testsupport.InMemoryStaffSessionStore;
import org.hmscommunity.testsupport.TestDoublesConfiguration;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.EnumSource;
import org.junit.jupiter.params.provider.MethodSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

/**
 * US-02 (#132): yedi rolün tamamı için izinli ve yasak istekleri gerçek filtre zinciri üzerinden doğrular.
 * Beklenen matris veritabanının başlangıç matrisidir; aynı beklentinin gerçek PostgreSQL ile de sağlandığı
 * {@code PostgresAuthorizationTest} içinde doğrulanır. Uç noktaların iş davranışı kendi testlerindedir.
 */
@SpringBootTest
@AutoConfigureMockMvc
@Import(TestDoublesConfiguration.class)
class RoleBasedAccessIntegrationTest {

    private static final String SOME_PATIENT = "/api/v1/patients/6f1c2b9e-3d4a-4f5b-8c6d-7e8f9a0b1c2d";

    @Autowired MockMvc mvc;

    public enum ProtectedRoute {
        REGISTER_PATIENT(Permission.PATIENT_CREATE,
            () -> post("/api/v1/patients").contentType(MediaType.APPLICATION_JSON).content("{}")),
        SEARCH_PATIENTS(Permission.PATIENT_VIEW, () -> get("/api/v1/patients").param("name", "test")),
        VIEW_PATIENT(Permission.PATIENT_VIEW, () -> get(SOME_PATIENT)),
        UPDATE_PATIENT(Permission.PATIENT_UPDATE,
            () -> put(SOME_PATIENT).contentType(MediaType.APPLICATION_JSON).content("{}")),
        LIST_DOCTORS(Permission.DOCTOR_DIRECTORY_VIEW, () -> get("/api/v1/staff").param("department", "Kardiyoloji")),
        LIST_DEPARTMENTS(Permission.DOCTOR_DIRECTORY_VIEW, () -> get("/api/v1/departments")),
        LIST_FREE_SLOTS(Permission.APPOINTMENT_CREATE, () -> get("/api/v1/appointments/available-slots")),
        BOOK_APPOINTMENT(Permission.APPOINTMENT_CREATE,
            () -> post("/api/v1/appointments").contentType(MediaType.APPLICATION_JSON).content("{}")),
        VIEW_ANY_SCHEDULE(Permission.APPOINTMENT_VIEW,
            () -> get("/api/v1/appointments").param("clinicianId", "6f1c2b9e-3d4a-4f5b-8c6d-7e8f9a0b1c2d")),
        CANCEL_APPOINTMENT(Permission.APPOINTMENT_CANCEL,
            () -> post("/api/v1/appointments/6f1c2b9e-3d4a-4f5b-8c6d-7e8f9a0b1c2d/cancel")),
        RESCHEDULE_APPOINTMENT(Permission.APPOINTMENT_RESCHEDULE,
            () -> post("/api/v1/appointments/6f1c2b9e-3d4a-4f5b-8c6d-7e8f9a0b1c2d/reschedule")
                .contentType(MediaType.APPLICATION_JSON).content("{}")),
        CHECK_IN_APPOINTMENT(Permission.APPOINTMENT_CHECK_IN,
            () -> post("/api/v1/appointments/6f1c2b9e-3d4a-4f5b-8c6d-7e8f9a0b1c2d/check-in")),
        MARK_NO_SHOW(Permission.APPOINTMENT_CHECK_IN,
            () -> post("/api/v1/appointments/6f1c2b9e-3d4a-4f5b-8c6d-7e8f9a0b1c2d/no-show")),
        START_ENCOUNTER(Permission.ENCOUNTER_MANAGE,
            () -> post("/api/v1/encounters").contentType(MediaType.APPLICATION_JSON).content("{}")),
        COMPLETE_ENCOUNTER(Permission.ENCOUNTER_MANAGE,
            () -> patch("/api/v1/encounters/6f1c2b9e-3d4a-4f5b-8c6d-7e8f9a0b1c2d")
                .contentType(MediaType.APPLICATION_JSON).content("{}")),
        LIST_PATIENT_EXAMINATIONS(Permission.CLINICAL_RECORD_VIEW, () -> get(SOME_PATIENT + "/examinations")),
        VIEW_MEDICAL_HISTORY(Permission.CLINICAL_RECORD_VIEW, () -> get(SOME_PATIENT + "/medical-history")),
        RECORD_MEDICAL_HISTORY(Permission.CLINICAL_RECORD_EDIT,
            () -> put(SOME_PATIENT + "/medical-history").contentType(MediaType.APPLICATION_JSON).content("{}")),
        VIEW_MEDICATIONS(Permission.CLINICAL_RECORD_VIEW, () -> get(SOME_PATIENT + "/medications")),
        ADD_MEDICATION(Permission.CLINICAL_RECORD_EDIT,
            () -> post(SOME_PATIENT + "/medications").contentType(MediaType.APPLICATION_JSON).content("{}")),
        UPDATE_MEDICATION(Permission.CLINICAL_RECORD_EDIT,
            () -> put(SOME_PATIENT + "/medications/6f1c2b9e-3d4a-4f5b-8c6d-7e8f9a0b1c2d")
                .contentType(MediaType.APPLICATION_JSON).content("{}")),
        LIST_REPORTS(Permission.CLINICAL_RECORD_VIEW, () -> get(SOME_PATIENT + "/reports")),
        VIEW_REPORT(Permission.CLINICAL_RECORD_VIEW,
            () -> get(SOME_PATIENT + "/reports/6f1c2b9e-3d4a-4f5b-8c6d-7e8f9a0b1c2d")),
        DOWNLOAD_REPORT(Permission.CLINICAL_RECORD_VIEW,
            () -> get(SOME_PATIENT + "/reports/6f1c2b9e-3d4a-4f5b-8c6d-7e8f9a0b1c2d/file")),
        // Geçersiz JSON: yetki geçildiyse 400 alır; hekim kimliği kuralından önce ayrıştırma hatası döner.
        CREATE_REPORT(Permission.CLINICAL_RECORD_EDIT,
            () -> post(SOME_PATIENT + "/reports").contentType(MediaType.APPLICATION_JSON).content("{")),
        VIEW_CLINICAL_NOTE(Permission.CLINICAL_RECORD_VIEW,
            () -> get("/api/v1/encounters/6f1c2b9e-3d4a-4f5b-8c6d-7e8f9a0b1c2d/clinical-note")),
        WRITE_CLINICAL_NOTE(Permission.CLINICAL_NOTE_EDIT,
            () -> put("/api/v1/encounters/6f1c2b9e-3d4a-4f5b-8c6d-7e8f9a0b1c2d/clinical-note")
                .contentType(MediaType.APPLICATION_JSON).content("{}")),
        LIST_ICD10_CODES(Permission.CLINICAL_RECORD_VIEW, () -> get("/api/v1/icd10-codes")),
        LIST_WARDS(Permission.WARD_OCCUPANCY_VIEW, () -> get("/api/v1/wards")),
        LIST_ALL_WARDS(Permission.WARD_MANAGE, () -> get("/api/v1/wards").param("includeClosed", "true")),
        CREATE_WARD(Permission.WARD_MANAGE,
            () -> post("/api/v1/wards").contentType(MediaType.APPLICATION_JSON).content("{}")),
        UPDATE_WARD(Permission.WARD_MANAGE,
            () -> put("/api/v1/wards/6f1c2b9e-3d4a-4f5b-8c6d-7e8f9a0b1c2d").contentType(MediaType.APPLICATION_JSON).content("{}")),
        CREATE_BED(Permission.WARD_MANAGE,
            () -> post("/api/v1/wards/6f1c2b9e-3d4a-4f5b-8c6d-7e8f9a0b1c2d/beds").contentType(MediaType.APPLICATION_JSON).content("{}")),
        UPDATE_BED(Permission.WARD_MANAGE,
            () -> put("/api/v1/beds/6f1c2b9e-3d4a-4f5b-8c6d-7e8f9a0b1c2d").contentType(MediaType.APPLICATION_JSON).content("{}")),
        DELETE_BED(Permission.WARD_MANAGE,
            () -> org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete("/api/v1/beds/6f1c2b9e-3d4a-4f5b-8c6d-7e8f9a0b1c2d")),
        MAINTENANCE_WORKLIST(Permission.BED_STATUS_MANAGE, () -> get("/api/v1/beds/maintenance")),
        MAINTENANCE_STAFF(Permission.BED_STATUS_MANAGE, () -> get("/api/v1/beds/maintenance/staff")),
        CHANGE_BED_STATUS(EnumSet.of(Permission.BED_STATUS_MANAGE, Permission.BED_CLEANING_COMPLETE),
            () -> put("/api/v1/beds/6f1c2b9e-3d4a-4f5b-8c6d-7e8f9a0b1c2d/status").contentType(MediaType.APPLICATION_JSON).content("{}")),
        CLEANING_WORKLIST(Permission.BED_CLEANING_COMPLETE, () -> get("/api/v1/beds/cleaning")),
        LIST_ADMISSIONS(Permission.ADMISSION_VIEW, () -> get("/api/v1/admissions")),
        ADMIT_PATIENT(Permission.ADMISSION_MANAGE,
            () -> post("/api/v1/admissions").contentType(MediaType.APPLICATION_JSON).content("{}")),
        DISCHARGE_PATIENT(Permission.ADMISSION_MANAGE,
            () -> post("/api/v1/admissions/6f1c2b9e-3d4a-4f5b-8c6d-7e8f9a0b1c2d/discharge")),
        ADMISSION_PATIENT_LOOKUP(Permission.ADMISSION_MANAGE,
            () -> get("/api/v1/admissions/patient-lookup").param("query", "x")),
        UPDATE_ADMISSION(Permission.ADMISSION_MANAGE,
            () -> put("/api/v1/admissions/6f1c2b9e-3d4a-4f5b-8c6d-7e8f9a0b1c2d").contentType(MediaType.APPLICATION_JSON).content("{}")),
        ADMISSION_PHYSICIANS(Permission.ADMISSION_MANAGE, () -> get("/api/v1/admissions/physicians")),
        LIST_SHIFTS(Permission.DEPARTMENT_MANAGE, () -> get("/api/v1/shifts")),
        CREATE_SHIFT(Permission.DEPARTMENT_MANAGE,
            () -> post("/api/v1/shifts").contentType(MediaType.APPLICATION_JSON).content("{}")),
        UPDATE_SHIFT(Permission.DEPARTMENT_MANAGE,
            () -> put("/api/v1/shifts/6f1c2b9e-3d4a-4f5b-8c6d-7e8f9a0b1c2d").contentType(MediaType.APPLICATION_JSON).content("{}")),
        DELETE_SHIFT(Permission.DEPARTMENT_MANAGE,
            () -> org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete("/api/v1/shifts/6f1c2b9e-3d4a-4f5b-8c6d-7e8f9a0b1c2d")),
        STAFF_ACTIVITY(Permission.DOCTOR_DIRECTORY_VIEW, () -> get("/api/v1/staff/activity")),
        DAY_SLOTS(EnumSet.of(Permission.APPOINTMENT_CREATE, Permission.APPOINTMENT_RESCHEDULE),
            () -> get("/api/v1/appointments/slots").param("clinicianId", "6f1c2b9e-3d4a-4f5b-8c6d-7e8f9a0b1c2d").param("date", "2030-01-07")),
        BED_CAPACITY(Permission.WARD_OCCUPANCY_VIEW, () -> get("/api/v1/bed-capacity")),
        VIEW_BED(EnumSet.of(Permission.WARD_OCCUPANCY_VIEW, Permission.WARD_MANAGE), () -> get("/api/v1/beds/6f1c2b9e-3d4a-4f5b-8c6d-7e8f9a0b1c2d")),
        ASSIGN_WARD_DEPARTMENT(Permission.WARD_MANAGE,
            () -> put("/api/v1/wards/6f1c2b9e-3d4a-4f5b-8c6d-7e8f9a0b1c2d/department").contentType(MediaType.APPLICATION_JSON).content("{}")),
        LIST_FLOORS(EnumSet.of(Permission.WARD_OCCUPANCY_VIEW, Permission.WARD_MANAGE, Permission.BED_CLEANING_COMPLETE),
            () -> get("/api/v1/facility/floors")),
        VIEW_FLOOR_MAP(EnumSet.of(Permission.WARD_OCCUPANCY_VIEW, Permission.WARD_MANAGE, Permission.BED_CLEANING_COMPLETE),
            () -> get("/api/v1/facility/floors/6f1c2b9e-3d4a-4f5b-8c6d-7e8f9a0b1c2d/map")),
        CREATE_FLOOR(Permission.WARD_MANAGE,
            () -> post("/api/v1/facility/floors").contentType(MediaType.APPLICATION_JSON).content("{}")),
        UPDATE_FLOOR(Permission.WARD_MANAGE,
            () -> put("/api/v1/facility/floors/6f1c2b9e-3d4a-4f5b-8c6d-7e8f9a0b1c2d").contentType(MediaType.APPLICATION_JSON).content("{}")),
        SAVE_FLOOR_MAP(Permission.WARD_MANAGE,
            () -> put("/api/v1/facility/floors/6f1c2b9e-3d4a-4f5b-8c6d-7e8f9a0b1c2d/map").contentType(MediaType.APPLICATION_JSON).content("{}")),
        DELETE_FLOOR(Permission.WARD_MANAGE,
            () -> org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete("/api/v1/facility/floors/6f1c2b9e-3d4a-4f5b-8c6d-7e8f9a0b1c2d")),
        LAB_CATALOG(EnumSet.of(Permission.LAB_REQUEST_CREATE, Permission.LAB_WORKLIST_VIEW, Permission.LAB_RESULT_VIEW),
            () -> get("/api/v1/lab-tests")),
        LAB_WORKLIST(Permission.LAB_WORKLIST_VIEW, () -> get("/api/v1/lab-orders/pending")),
        LAB_ORDERS_OF_ENCOUNTER(Permission.LAB_RESULT_VIEW,
            () -> get("/api/v1/lab-orders").param("encounterId", "6f1c2b9e-3d4a-4f5b-8c6d-7e8f9a0b1c2d")),
        REQUEST_LAB_TEST(Permission.LAB_REQUEST_CREATE,
            () -> post("/api/v1/lab-orders").contentType(MediaType.APPLICATION_JSON).content("{}")),
        ENTER_LAB_RESULT(Permission.LAB_RESULT_ENTER,
            () -> post("/api/v1/lab-orders/6f1c2b9e-3d4a-4f5b-8c6d-7e8f9a0b1c2d/results")
                .contentType(MediaType.APPLICATION_JSON).content("{}")),
        VIEW_LAB_RESULT(Permission.LAB_RESULT_VIEW, () -> get("/api/v1/lab-orders/6f1c2b9e-3d4a-4f5b-8c6d-7e8f9a0b1c2d/results")),
        VIEW_AUDIT_EVENT(Permission.AUDIT_LOG_VIEW, () -> get("/api/v1/audit-events/1")),
        VIEW_AUDIT_ACTIVITY(Permission.AUDIT_LOG_VIEW, () -> get("/api/v1/audit-events/activity")),
        EXPORT_AUDIT_EVENTS(Permission.AUDIT_LOG_VIEW, () -> get("/api/v1/audit-events/export").param("username", "no.such.user")),
        LIST_AUDIT_ENTITY_TYPES(Permission.AUDIT_LOG_VIEW, () -> get("/api/v1/audit-entity-types"));

        /** Bu izinlerden birine sahip rol yetkilendirmeyi geçer. */
        public final Set<Permission> permissions;
        public final Supplier<MockHttpServletRequestBuilder> request;

        ProtectedRoute(Permission permission, Supplier<MockHttpServletRequestBuilder> request) {
            this(EnumSet.of(permission), request);
        }

        ProtectedRoute(Set<Permission> anyOf, Supplier<MockHttpServletRequestBuilder> request) {
            this.permissions = anyOf;
            this.request = request;
        }

        public boolean allowedWith(Set<Permission> granted) {
            return permissions.stream().anyMatch(granted::contains);
        }
    }

    public static Stream<Arguments> everyRoleOnEveryRoute() {
        return Arrays.stream(StaffRole.values())
            .flatMap(role -> Arrays.stream(ProtectedRoute.values()).map(route -> Arguments.of(role, route)));
    }

    @ParameterizedTest(name = "{0} -> {1}")
    @MethodSource("everyRoleOnEveryRoute")
    void roleIsAllowedOrForbiddenAccordingToTheMatrix(StaffRole role, ProtectedRoute route) throws Exception {
        String token = loginAs(mvc, role);

        int statusCode = mvc.perform(route.request.get().header(HttpHeaders.AUTHORIZATION, bearer(token)))
            .andReturn().getResponse().getStatus();

        if (route.allowedWith(InMemoryStaffSessionStore.INITIAL_DATABASE_MATRIX.getOrDefault(role, Set.of()))) {
            // İzinli rol yetkilendirmeyi geçer; sonucu (200/201/400/404) iş kuralları belirler.
            assertThat(statusCode).isNotIn(401, 403);
        } else {
            assertThat(statusCode).isEqualTo(403);
        }
    }

    @ParameterizedTest
    @EnumSource(ProtectedRoute.class)
    void unauthenticatedRequestsAreRejectedWith401(ProtectedRoute route) throws Exception {
        mvc.perform(route.request.get())
            .andExpect(status().isUnauthorized())
            .andExpect(jsonPath("$.code").value("UNAUTHENTICATED"));
    }

    @Test
    void forbiddenResponseUsesProblemFormat() throws Exception {
        String token = loginAs(mvc, StaffRole.CLEANING_STAFF);

        mvc.perform(get("/api/v1/patients").param("name", "test").header(HttpHeaders.AUTHORIZATION, bearer(token)))
            .andExpect(status().isForbidden())
            .andExpect(content().contentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON))
            .andExpect(jsonPath("$.code").value("ACCESS_DENIED"))
            .andExpect(jsonPath("$.status").value(403));
    }

    /** Gösterge panelini her rol açar; hangi bölümlerin döndüğünü PostgresAnalyticsTest denetler. */
    @ParameterizedTest
    @EnumSource(StaffRole.class)
    void dashboardIsOpenToEveryAuthenticatedRoleOnly(StaffRole role) throws Exception {
        assertThat(mvc.perform(get("/api/v1/dashboard").header(HttpHeaders.AUTHORIZATION, bearer(loginAs(mvc, role))))
            .andReturn().getResponse().getStatus()).isNotIn(401, 403);
        mvc.perform(get("/api/v1/dashboard")).andExpect(status().isUnauthorized());
    }

    @ParameterizedTest
    @EnumSource(StaffRole.class)
    void undeclaredRoutesAreForbiddenForEveryAuthenticatedRole(StaffRole role) throws Exception {
        String token = loginAs(mvc, role);

        // #153 lab uçlarını tanımladı; burada hâlâ tanımsız olan bir uç denenir.
        mvc.perform(get("/api/v1/lab-orders/6f1c2b9e-3d4a-4f5b-8c6d-7e8f9a0b1c2d")
                .header(HttpHeaders.AUTHORIZATION, bearer(token)))
            .andExpect(status().isForbidden());
        mvc.perform(get("/api/v1/not-a-route").header(HttpHeaders.AUTHORIZATION, bearer(token)))
            .andExpect(status().isForbidden());
    }

    @ParameterizedTest
    @EnumSource(StaffRole.class)
    void everyRoleCanAuthenticateAndLogOut(StaffRole role) throws Exception {
        String token = loginAs(mvc, role);

        mvc.perform(post("/api/v1/auth/logout").header(HttpHeaders.AUTHORIZATION, bearer(token)))
            .andExpect(status().isNoContent());
    }
}
