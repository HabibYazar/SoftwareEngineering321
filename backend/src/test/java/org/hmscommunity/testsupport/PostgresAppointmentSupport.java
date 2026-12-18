package org.hmscommunity.testsupport;

import static org.hmscommunity.testsupport.ApiTestSupport.bearer;
import static org.hmscommunity.testsupport.ApiTestSupport.json;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.SQLException;
import java.sql.Statement;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;
import org.hmscommunity.patients.application.PatientService;
import org.hmscommunity.security.AuthenticatedStaff;
import org.hmscommunity.security.StaffRole;
import org.hmscommunity.testsupport.PostgresTestDatabase.Physician;
import org.junit.jupiter.api.BeforeEach;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.simple.JdbcClient;

/**
 * Randevu ve muayene kaydı testlerinin ortak PostgreSQL hazırlığı: her test kendi sentetik hastası ve
 * haftanın her günü 09:00-17:00 çalışan kendi iki hekimiyle çalışır; testler birbirini etkilemez.
 */
public abstract class PostgresAppointmentSupport extends PostgresIntegrationTest {

    protected static final ZoneId ZONE = ZoneId.of("Europe/Istanbul");
    protected static final LocalDate DAY = LocalDate.now(ZONE).plusDays(2);
    private static final ObjectMapper JSON = new ObjectMapper();

    /** Uygulamanın kendi bağlantısı (yalnızca hms_app yetkileri). */
    @Autowired protected JdbcClient applicationJdbc;
    @Autowired private PatientService patientService;

    protected Physician physician;
    protected Physician otherPhysician;
    protected UUID patientId;
    protected String receptionistToken;
    protected AuthenticatedStaff receptionist;

    @BeforeEach
    void prepareAppointments() throws Exception {
        physician = database().createPhysician();
        otherPhysician = database().createPhysician();
        receptionistToken = login(StaffRole.RECEPTIONIST);
        receptionist = accessTokens.resolve(receptionistToken).orElseThrow().staff();
        patientId = patientService.register(SyntheticPatients.uniqueNationalId(), SyntheticPatients.mildDetails(),
            receptionist).id();
    }

    /**
     * Randevuyu, tetikleyicileri bu işlem için devre dışı bırakarak hastane saatiyle verilen güne taşır. Kâğıttan
     * geç girilen geçmiş randevuları ve bugünün saati geçmiş randevularını taklit eder (#304); geçmişe randevu
     * vermeyi yasaklayan kural (HB003) yeni randevu içindir.
     */
    protected static void moveAppointment(UUID appointmentId, LocalDate day, LocalTime time) {
        Instant start = day.atTime(time).atZone(ZONE).toInstant();
        database().admin().sql("DO $$ BEGIN PERFORM set_config('session_replication_role', 'replica', true); "
            + "UPDATE appointments SET starts_at = '%s', ends_at = '%s' WHERE id = '%s'; END $$"
                .formatted(start, start.plusSeconds(900), appointmentId))
            .update();
    }

    protected static Instant slot(int hour, int minute) {
        return DAY.atTime(LocalTime.of(hour, minute)).atZone(ZONE).toInstant();
    }

    protected Map<String, Object> body(Instant start) {
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("patientId", patientId.toString());
        body.put("clinicianId", physician.staffMemberId().toString());
        body.put("startsAt", start.toString());
        body.put("endsAt", start.plusSeconds(900).toString());
        return body;
    }

    protected UUID bookViaApi(Instant start) throws Exception {
        String response = mvc.perform(post("/api/v1/appointments")
                .header(HttpHeaders.AUTHORIZATION, bearer(receptionistToken))
                .contentType(MediaType.APPLICATION_JSON).content(json(body(start))))
            .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString();
        return UUID.fromString(JSON.readTree(response).get("id").asText());
    }

    protected String login(Physician physician) throws Exception {
        return login(physician.username(), SyntheticStaff.PASSWORD);
    }

    protected AuthenticatedStaff signedIn(Physician physician) throws Exception {
        return accessTokens.resolve(login(physician)).orElseThrow().staff();
    }

    protected long activeAppointments(Instant start) {
        return database().admin().sql("""
                SELECT count(*) FROM appointments WHERE physician_id = ? AND starts_at = ? AND status <> 'CANCELLED'""")
            .params(physician.staffMemberId(), start.atOffset(ZoneOffset.UTC)).query(Long.class).single();
    }

    /** Muayeneyi, US-15'in (#108) yapacağı gibi tek işlemde başlatır: randevu durumu ve muayene kaydı birlikte. */
    protected UUID startEncounter(UUID appointmentId) throws SQLException {
        UUID encounterId = UUID.randomUUID();
        inTransaction(("SELECT hms_set_context('%s', NULL); "
            + "UPDATE appointments SET status = 'IN_EXAMINATION' WHERE id = '%s'; "
            + "INSERT INTO encounters (id, appointment_id, patient_id, physician_id) VALUES ('%s', '%s', '%s', '%s')")
            .formatted(physician.accountId(), appointmentId, encounterId, appointmentId, patientId, physician.staffMemberId()));
        return encounterId;
    }

    /**
     * Muayeneyi, US-15'in (#108) yapacağı gibi tek işlemde tamamlar: randevu ve muayene birlikte COMPLETED.
     * V13 bu ikisinin ayrı ayrı tamamlanmasını commit anında HB005 ile reddeder.
     */
    protected void completeEncounter(UUID appointmentId, UUID encounterId) throws SQLException {
        inTransaction(("SELECT hms_set_context('%s', NULL); "
            + "UPDATE appointments SET status = 'COMPLETED' WHERE id = '%s'; "
            + "UPDATE encounters SET status = 'COMPLETED', completed_at = now() WHERE id = '%s'")
            .formatted(physician.accountId(), appointmentId, encounterId));
    }

    /** İfadeleri, uygulamanın en az yetkili kullanıcısıyla tek bir işlemde çalıştırır. */
    protected static void inTransaction(String statements) throws SQLException {
        try (Connection connection = DriverManager.getConnection(database().jdbcUrl(), database().appUser(),
                database().appPassword());
             Statement statement = connection.createStatement()) {
            connection.setAutoCommit(false);
            statement.execute(statements);
            connection.commit();
        }
    }

    protected String statusOf(UUID appointmentId) {
        return database().admin().sql("SELECT status FROM appointments WHERE id = ?").param(appointmentId)
            .query(String.class).single();
    }
}
