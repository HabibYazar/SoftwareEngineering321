package org.hmscommunity.appointments.api;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hmscommunity.testsupport.ApiTestSupport.bearer;
import static org.hmscommunity.testsupport.ApiTestSupport.json;
import static org.hmscommunity.testsupport.ApiTestSupport.loginAs;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.time.DayOfWeek;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.OffsetDateTime;
import java.time.temporal.TemporalAdjusters;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;
import org.hmscommunity.patients.domain.Patient;
import org.hmscommunity.security.StaffRole;
import org.hmscommunity.testsupport.InMemoryAppointmentRepository;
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
import org.springframework.test.web.servlet.ResultActions;

/** US-11 (#185) uç noktalarının HTTP sözleşmesi. */
@SpringBootTest
@AutoConfigureMockMvc
@Import(TestDoublesConfiguration.class)
class AppointmentBookingApiTest {

    /** Her zaman gelecekte bir pazartesi; yerel saatle 10:00. */
    private static final LocalDate MONDAY =
        LocalDate.now(InMemoryAppointmentRepository.ZONE).plusDays(1).with(TemporalAdjusters.nextOrSame(DayOfWeek.MONDAY));
    private static final OffsetDateTime TEN =
        MONDAY.atTime(LocalTime.of(10, 0)).atZone(InMemoryAppointmentRepository.ZONE).toOffsetDateTime();

    @Autowired MockMvc mvc;
    @Autowired InMemoryAppointmentRepository appointments;
    @Autowired InMemoryPatientRepository patients;
    private String receptionist;
    private UUID patientId;

    @BeforeEach
    void setUp() throws Exception {
        appointments.clear();
        patients.clear();
        patientId = patients.insert(Patient.create(UUID.randomUUID(), SyntheticPatients.NATIONAL_ID,
            SyntheticPatients.mildDetails()), null).id();
        receptionist = loginAs(mvc, StaffRole.RECEPTIONIST);
    }

    private Map<String, Object> body() {
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("patientId", patientId.toString());
        body.put("clinicianId", InMemoryAppointmentRepository.CLINICIAN.toString());
        body.put("startsAt", TEN.toString());
        body.put("endsAt", TEN.plusMinutes(15).toString());
        return body;
    }

    private ResultActions book(Map<String, Object> body) throws Exception {
        return mvc.perform(post("/api/v1/appointments").header(HttpHeaders.AUTHORIZATION, bearer(receptionist))
            .contentType(MediaType.APPLICATION_JSON).content(json(body)));
    }

    @Test
    void bookingReturnsTheContractFieldsInTheHospitalTimeZone() throws Exception {
        book(body())
            .andExpect(status().isCreated())
            .andExpect(jsonPath("$.id").isNotEmpty())
            .andExpect(jsonPath("$.patientId").value(patientId.toString()))
            .andExpect(jsonPath("$.clinicianId").value(InMemoryAppointmentRepository.CLINICIAN.toString()))
            .andExpect(jsonPath("$.startsAt").value(MONDAY + "T10:00:00+03:00"))
            .andExpect(jsonPath("$.endsAt").value(MONDAY + "T10:15:00+03:00"))
            .andExpect(jsonPath("$.status").value("SCHEDULED"));
        assertThat(appointments.count()).isEqualTo(1);
    }

    @Test
    void timesInAnotherOffsetDescribeTheSameSlot() throws Exception {
        book(body()).andExpect(status().isCreated());
        Map<String, Object> utc = body();
        utc.put("startsAt", TEN.toInstant().toString());
        utc.put("endsAt", TEN.plusMinutes(15).toInstant().toString());

        book(utc).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("SLOT_UNAVAILABLE"));
    }

    @Test
    void missingAndMalformedFieldsAreFieldErrors() throws Exception {
        Map<String, Object> missing = body();
        missing.remove("patientId");
        missing.remove("endsAt");
        book(missing).andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.errors.length()").value(2));
        Map<String, Object> malformed = body();
        malformed.put("startsAt", "tomorrow");
        book(malformed).andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.errors[0].field").value("startsAt"));
        Map<String, Object> withoutOffset = body();
        withoutOffset.put("startsAt", MONDAY + "T10:00:00");
        book(withoutOffset).andExpect(status().isBadRequest());
    }

    @Test
    void ruleViolationsUseTheDocumentedCodes() throws Exception {
        Map<String, Object> past = body();
        past.put("startsAt", "2020-01-06T10:00:00+03:00");
        past.put("endsAt", "2020-01-06T10:15:00+03:00");
        book(past).andExpect(status().isBadRequest()).andExpect(jsonPath("$.errors[0].code").value("InPast"));

        Map<String, Object> lunch = body();
        lunch.put("startsAt", TEN.withHour(12).toString());
        lunch.put("endsAt", TEN.withHour(12).plusMinutes(15).toString());
        book(lunch).andExpect(status().isBadRequest()).andExpect(jsonPath("$.errors[0].code").value("OutsideWorkingHours"));

        Map<String, Object> unknownPatient = body();
        unknownPatient.put("patientId", UUID.randomUUID().toString());
        book(unknownPatient).andExpect(status().isNotFound()).andExpect(jsonPath("$.code").value("PATIENT_NOT_FOUND"));

        Map<String, Object> unknownClinician = body();
        unknownClinician.put("clinicianId", UUID.randomUUID().toString());
        book(unknownClinician).andExpect(status().isNotFound()).andExpect(jsonPath("$.code").value("CLINICIAN_NOT_FOUND"));
        assertThat(appointments.count()).isZero();
    }

    @Test
    void bookedSlotDisappearsFromTheAvailableSlots() throws Exception {
        String path = "/api/v1/appointments/available-slots";
        mvc.perform(get(path).param("clinicianId", InMemoryAppointmentRepository.CLINICIAN.toString())
                .param("date", MONDAY.toString()).header(HttpHeaders.AUTHORIZATION, bearer(receptionist)))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.length()").value(28))
            .andExpect(jsonPath("$[4].startsAt").value(MONDAY + "T10:00:00+03:00"));
        book(body()).andExpect(status().isCreated());
        mvc.perform(get(path).param("clinicianId", InMemoryAppointmentRepository.CLINICIAN.toString())
                .param("date", MONDAY.toString()).header(HttpHeaders.AUTHORIZATION, bearer(receptionist)))
            .andExpect(jsonPath("$.length()").value(27))
            .andExpect(jsonPath("$[4].startsAt").value(MONDAY + "T10:15:00+03:00"));
    }

    @Test
    void slotQueryParametersAreValidated() throws Exception {
        mvc.perform(get("/api/v1/appointments/available-slots").param("date", MONDAY.toString())
                .header(HttpHeaders.AUTHORIZATION, bearer(receptionist)))
            .andExpect(status().isBadRequest());
        mvc.perform(get("/api/v1/appointments/available-slots").param("clinicianId", "x").param("date", "yarın")
                .header(HttpHeaders.AUTHORIZATION, bearer(receptionist)))
            .andExpect(status().isBadRequest());
    }

    @Test
    void onlyAuthorizedRolesMayBook() throws Exception {
        mvc.perform(post("/api/v1/appointments").contentType(MediaType.APPLICATION_JSON).content(json(body())))
            .andExpect(status().isUnauthorized());
        for (StaffRole role : new StaffRole[] {StaffRole.PHYSICIAN, StaffRole.NURSE, StaffRole.LAB_TECHNICIAN,
                StaffRole.PATIENT_CARE_ASSISTANT, StaffRole.CLEANING_STAFF}) {
            mvc.perform(post("/api/v1/appointments").header(HttpHeaders.AUTHORIZATION, bearer(loginAs(mvc, role)))
                    .contentType(MediaType.APPLICATION_JSON).content(json(body())))
                .andExpect(status().isForbidden());
        }
        assertThat(appointments.count()).isZero();
    }

    /** US-05: the historical doctor lookup is limited to staff who may view any doctor's schedule. */
    @Test
    void historicalClinicianLookupRequiresAppointmentViewPermission() throws Exception {
        book(body()).andExpect(status().isCreated());

        mvc.perform(get("/api/v1/appointments/history-clinicians").header(HttpHeaders.AUTHORIZATION, bearer(receptionist)))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$[0].id").value(InMemoryAppointmentRepository.CLINICIAN.toString()))
            .andExpect(jsonPath("$[0].displayName").value("Dr. Deneme Hekim"));
        mvc.perform(get("/api/v1/appointments/history-clinicians")).andExpect(status().isUnauthorized());
        for (StaffRole role : new StaffRole[] {StaffRole.PHYSICIAN, StaffRole.NURSE, StaffRole.LAB_TECHNICIAN,
                StaffRole.PATIENT_CARE_ASSISTANT, StaffRole.CLEANING_STAFF}) {
            mvc.perform(get("/api/v1/appointments/history-clinicians").header(HttpHeaders.AUTHORIZATION, bearer(loginAs(mvc, role))))
                .andExpect(status().isForbidden());
        }
    }
}
