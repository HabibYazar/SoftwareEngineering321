package org.hmscommunity.records.infrastructure;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.hmscommunity.testsupport.ApiTestSupport.bearer;
import static org.hmscommunity.testsupport.ApiTestSupport.json;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.sql.SQLException;
import java.time.LocalDate;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;
import org.hmscommunity.security.StaffRole;
import org.hmscommunity.testsupport.PostgresAppointmentSupport;
import org.hmscommunity.testsupport.RequiresPostgres;
import org.hmscommunity.testsupport.SyntheticPdf;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.web.servlet.ResultActions;

/** US-17.3 (#133): tıbbi raporlar ve PDF ekleri, gerçek PostgreSQL ve gerçek oturumlarla. */
@RequiresPostgres
class PostgresMedicalReportTest extends PostgresAppointmentSupport {

    private static final LocalDate TODAY = LocalDate.now(ZONE);
    private static final byte[] PDF = SyntheticPdf.minimal();
    private String physicianToken;

    @BeforeEach
    void signIn() throws Exception {
        physicianToken = login(physician);
    }

    private String path() {
        return "/api/v1/patients/" + patientId + "/reports";
    }

    private static Map<String, Object> report(String title, LocalDate date, String content) {
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("type", "SICK_LEAVE");
        body.put("title", title);
        body.put("reportDate", date.toString());
        if (content != null) {
            body.put("content", content);
        }
        return body;
    }

    private ResultActions create(String token, Map<String, Object> body) throws Exception {
        return mvc.perform(post(path()).header(HttpHeaders.AUTHORIZATION, bearer(token))
            .contentType(MediaType.APPLICATION_JSON).content(json(body)));
    }

    private ResultActions upload(String token, Map<String, Object> body, String name, String type, byte[] file) throws Exception {
        return mvc.perform(multipart(path())
            .file(new MockMultipartFile("report", null, "application/json", json(body).getBytes("UTF-8")))
            .file(new MockMultipartFile("file", name, type, file))
            .header(HttpHeaders.AUTHORIZATION, bearer(token)));
    }

    private ResultActions read(String path, String token) throws Exception {
        return mvc.perform(get(path).header(HttpHeaders.AUTHORIZATION, bearer(token)));
    }

    private UUID uploaded() throws Exception {
        return id(upload(physicianToken, report("Sentetik PDF", TODAY, null), "İstirahat raporu.pdf", "application/pdf", PDF));
    }

    private static UUID id(ResultActions created) throws Exception {
        return UUID.fromString(new ObjectMapper().readTree(created.andExpect(status().isCreated())
            .andReturn().getResponse().getContentAsString()).get("id").asText());
    }

    private long reportCount() {
        return database().admin().sql("SELECT count(*) FROM medical_reports WHERE patient_id = ?").param(patientId)
            .query(Long.class).single();
    }

    @Test
    void textReportIsPersistedWithItsAuthor() throws Exception {
        UUID id = id(create(physicianToken, report("Sentetik istirahat", TODAY, "Sentetik metin")));

        read(path() + "/" + id, physicianToken).andExpect(status().isOk())
            .andExpect(jsonPath("$.type").value("SICK_LEAVE"))
            .andExpect(jsonPath("$.title").value("Sentetik istirahat"))
            .andExpect(jsonPath("$.content").value("Sentetik metin"))
            .andExpect(jsonPath("$.authorId").value(physician.staffMemberId().toString()))
            .andExpect(jsonPath("$.authorName").isNotEmpty())
            .andExpect(jsonPath("$.attachment").doesNotExist());
        read(path() + "/" + id + "/file", physicianToken).andExpect(status().isNotFound());
    }

    @Test
    void pdfRoundTripsUnchangedAndIsServedAsAProtectedAttachment() throws Exception {
        UUID id = uploaded();

        read(path() + "/" + id, physicianToken)
            .andExpect(jsonPath("$.attachment.fileName").value("İstirahat raporu.pdf"))
            .andExpect(jsonPath("$.attachment.size").value(PDF.length));
        read(path() + "/" + id + "/file", physicianToken).andExpect(status().isOk())
            .andExpect(content().contentType(MediaType.APPLICATION_PDF))
            .andExpect(content().bytes(PDF))
            .andExpect(header().string(HttpHeaders.CONTENT_DISPOSITION, org.hamcrest.Matchers.startsWith("attachment;")))
            .andExpect(header().string(HttpHeaders.CACHE_CONTROL, org.hamcrest.Matchers.containsString("no-store")))
            .andExpect(header().string("X-Content-Type-Options", "nosniff"))
            .andExpect(header().string("Content-Security-Policy", "sandbox; default-src 'none'"));
    }

    @Test
    void reportsAreListedChronologicallyWithoutTheirContent() throws Exception {
        create(physicianToken, report("Bugün", TODAY, "Sentetik metin")).andExpect(status().isCreated());
        create(physicianToken, report("Geçen yıl", TODAY.minusYears(1), "Sentetik metin")).andExpect(status().isCreated());
        create(login(otherPhysician), report("Geçen ay", TODAY.minusMonths(1), "Sentetik metin")).andExpect(status().isCreated());
        uploaded();

        read(path(), physicianToken).andExpect(status().isOk())
            .andExpect(jsonPath("$[*].title").value(org.hamcrest.Matchers.contains("Geçen yıl", "Geçen ay", "Bugün", "Sentetik PDF")))
            .andExpect(jsonPath("$[0].content").doesNotExist())
            .andExpect(jsonPath("$[1].authorId").value(otherPhysician.staffMemberId().toString()))
            .andExpect(jsonPath("$[3].attachment.fileName").value("İstirahat raporu.pdf"));
    }

    @Test
    void invalidFilesAndReportsStoreNothing() throws Exception {
        Map<String, Object> body = report("Sentetik", TODAY, null);

        upload(physicianToken, body, "rapor.pdf", "application/pdf", "<html></html>".getBytes())
            .andExpect(status().isBadRequest()).andExpect(jsonPath("$.errors[0].code").value("InvalidPdf"));
        upload(physicianToken, body, "rapor.html", "text/html", PDF)
            .andExpect(status().isBadRequest()).andExpect(jsonPath("$.errors[0].code").value("UnsupportedFileType"));
        upload(physicianToken, body, "rapor.pdf", "application/pdf",
                SyntheticPdf.withObject("9 0 obj << /S /JavaScript /JS (app.alert(1)) >> endobj"))
            .andExpect(status().isBadRequest()).andExpect(jsonPath("$.errors[0].code").value("ForbiddenContent"));
        upload(physicianToken, body, "rapor.pdf", "application/pdf", SyntheticPdf.ofSize(5 * 1024 * 1024 + 1))
            .andExpect(status().isPayloadTooLarge()).andExpect(jsonPath("$.code").value("FILE_TOO_LARGE"));
        create(physicianToken, body).andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.errors[0].field").value("content"));
        mvc.perform(multipart(path()).file(new MockMultipartFile("file", "rapor.pdf", "application/pdf", PDF))
            .header(HttpHeaders.AUTHORIZATION, bearer(physicianToken))).andExpect(status().isBadRequest());
        mvc.perform(post(path()).header(HttpHeaders.AUTHORIZATION, bearer(physicianToken))
            .contentType(MediaType.TEXT_PLAIN).content("x")).andExpect(status().isUnsupportedMediaType())
            .andExpect(jsonPath("$.code").value("UNSUPPORTED_MEDIA_TYPE"));

        assertThat(reportCount()).isZero();
    }

    @Test
    void largestAllowedFileIsStored() throws Exception {
        byte[] largest = SyntheticPdf.ofSize(5 * 1024 * 1024);

        UUID id = id(upload(physicianToken, report("Sentetik", TODAY, null), "rapor.pdf", "application/pdf", largest));

        read(path() + "/" + id + "/file", physicianToken).andExpect(status().isOk()).andExpect(content().bytes(largest));
    }

    @Test
    void rolesWithoutTheClinicalPermissionsMayNotReadDownloadOrCreate() throws Exception {
        UUID id = uploaded();

        mvc.perform(get(path() + "/" + id + "/file")).andExpect(status().isUnauthorized());
        for (StaffRole role : new StaffRole[] {StaffRole.RECEPTIONIST, StaffRole.NURSE, StaffRole.PATIENT_CARE_ASSISTANT,
                StaffRole.LAB_TECHNICIAN, StaffRole.CLEANING_STAFF}) {
            String token = login(role);
            read(path(), token).andExpect(status().isForbidden());
            read(path() + "/" + id, token).andExpect(status().isForbidden());
            read(path() + "/" + id + "/file", token).andExpect(status().isForbidden());
            create(token, report("Sentetik", TODAY, "x")).andExpect(status().isForbidden());
            upload(token, report("Sentetik", TODAY, null), "rapor.pdf", "application/pdf", PDF).andExpect(status().isForbidden());
        }
        assertThat(reportCount()).isEqualTo(1);
    }

    /** Product Owner kararı, 22 Aralık 2026 (#324, FR-17.3.11): yönetici metin ve PDF raporunu kendi adına yazar. */
    @Test
    void theAdministratorCreatesReportsOnlyInTheirOwnName() throws Exception {
        String admin = login(StaffRole.ADMINISTRATOR);
        UUID adminStaff = database().admin().sql("SELECT staff_member_id FROM user_accounts WHERE id = ?")
            .param(database().accountId(StaffRole.ADMINISTRATOR)).query(UUID.class).single();
        markAuditStart();
        // İstekteki yazar alanı yok sayılır; rapor bir hekimin adına kaydedilemez.
        Map<String, Object> body = report("Sentetik yönetici raporu", TODAY, "Sentetik metin");
        body.put("authorId", physician.staffMemberId().toString());

        UUID text = id(create(admin, body));
        UUID pdf = id(upload(admin, report("Sentetik PDF", TODAY, null), "rapor.pdf", "application/pdf", PDF));

        for (UUID report : new UUID[] {text, pdf}) {
            read(path() + "/" + report, admin).andExpect(status().isOk())
                .andExpect(jsonPath("$.authorId").value(adminStaff.toString())).andExpect(jsonPath("$.authorName").isNotEmpty());
        }
        read(path() + "/" + pdf + "/file", physicianToken).andExpect(status().isOk()).andExpect(content().bytes(PDF));
        read(path(), physicianToken).andExpect(jsonPath("$.length()").value(2));
        assertThat(auditEventsSinceTestStart("RECORD_CREATE")).filteredOn(event -> text.equals(event.entityId())
            || pdf.equals(event.entityId())).hasSize(2)
            .allSatisfy(event -> assertThat(event.actorId()).isEqualTo(database().accountId(StaffRole.ADMINISTRATOR)));
        upload(admin, report("Sentetik", TODAY, null), "rapor.pdf", "application/pdf", "<html></html>".getBytes())
            .andExpect(status().isBadRequest());
        assertThat(reportCount()).isEqualTo(2);
    }

    @Test
    void reportsAreOnlyReachableThroughTheirOwnPatient() throws Exception {
        UUID id = uploaded();
        String foreign = "/api/v1/patients/" + UUID.randomUUID() + "/reports/" + id;

        read(foreign, physicianToken).andExpect(status().isNotFound()).andExpect(jsonPath("$.code").value("REPORT_NOT_FOUND"));
        mvc.perform(get(foreign + "/file").accept(MediaType.APPLICATION_PDF)
                .header(HttpHeaders.AUTHORIZATION, bearer(physicianToken)))
            .andExpect(status().isNotFound());
    }

    @Test
    void databaseEnforcesAuthorshipImmutabilityAndFileIntegrity() throws Exception {
        UUID id = uploaded();
        String asPhysician = "SELECT hms_set_context('%s', NULL); ".formatted(physician.accountId());
        String insert = "INSERT INTO medical_reports (patient_id, author_id, type, title, report_date, content) "
            + "VALUES ('%s', '%s', 'OTHER', 'Sentetik', '2026-01-01', %s)";
        String pdfHex = HexFormat.of().formatHex(PDF);

        assertRejected(insert.formatted(patientId, physician.staffMemberId(), "'x'"), "HA401");
        assertRejected(asPhysician + insert.formatted(patientId, otherPhysician.staffMemberId(), "'x'"), "HC002");
        assertRejected("SELECT hms_set_context('%s', NULL); ".formatted(receptionist.accountId())
            + insert.formatted(patientId, physician.staffMemberId(), "'x'"), "HA403");
        assertRejected(asPhysician + insert.formatted(patientId, physician.staffMemberId(), "NULL"), "23514");
        assertRejected(asPhysician + "UPDATE medical_reports SET title = 'x'", "42501");
        assertRejected(asPhysician + "UPDATE medical_report_files SET content = '\\x25504446'", "42501");
        assertRejected(asPhysician + "DELETE FROM medical_report_files", "42501");
        assertRejected(asPhysician + "INSERT INTO medical_report_files (report_id, content) VALUES ('%s', '\\x%s')"
            .formatted(UUID.randomUUID(), pdfHex), "23503");

        // Yönetici (şema sahibi) bağlantısı bile rapor ve dosyayı değiştiremez.
        assertThatThrownBy(() -> database().asAdministrator("UPDATE medical_reports SET title = 'x' WHERE id = ?", id))
            .hasMessageContaining("RECORD_LOCKED");
        assertThatThrownBy(() -> database().asAdministrator("UPDATE medical_report_files SET content = content WHERE report_id = ?", id))
            .hasMessageContaining("RECORD_LOCKED");

        // Raporda yazan boyut/özetle eşleşmeyen veya PDF olmayan içerik eklenemez.
        String reportWithFile = "INSERT INTO medical_reports (id, patient_id, author_id, type, title, report_date, file_name, "
            + "file_size, file_sha256) VALUES ('%s', '%s', '%s', 'OTHER', 'Sentetik', '2026-01-01', '%s', %d, repeat('a', 64)); ";
        UUID forged = UUID.randomUUID();
        assertRejected(asPhysician + reportWithFile.formatted(forged, patientId, physician.staffMemberId(), "a.pdf", PDF.length)
            + "INSERT INTO medical_report_files (report_id, content) VALUES ('%s', '\\x%s')".formatted(forged, pdfHex), "23514");
        assertRejected(asPhysician + reportWithFile.formatted(forged, patientId, physician.staffMemberId(), "../a.pdf", 5), "23514");
        assertRejected(asPhysician + reportWithFile.formatted(forged, patientId, physician.staffMemberId(), "a.pdf", 5242881), "23514");
    }

    @Test
    void creationAndEveryViewAreAuditedWithoutContent() throws Exception {
        UUID id = uploaded();
        read(path(), physicianToken);
        read(path() + "/" + id, physicianToken);
        read(path() + "/" + id + "/file", physicianToken);

        assertThat(auditEventsSinceTestStart("RECORD_CREATE"))
            .filteredOn(event -> "MEDICAL_REPORT".equals(event.entityType())).singleElement().satisfies(event -> {
                assertThat(event.entityId()).isEqualTo(id);
                assertThat(event.actorId()).isEqualTo(physician.accountId());
            });
        assertThat(auditEventsSinceTestStart("RECORD_VIEW")).extracting(event -> event.details().get("section").asText())
            .containsExactly("REPORTS", "REPORT", "REPORT_FILE");
        assertThat(auditEventsSinceTestStart()).allSatisfy(event ->
            assertThat(event.details().toString()).doesNotContain("Sentetik PDF").doesNotContain("İstirahat"));
    }

    @Test
    void completePatientDeletionRemovesReportsFilesAndMedications() throws Exception {
        uploaded();
        inTransaction(("SELECT hms_set_context('%s', NULL); INSERT INTO patient_medications (patient_id, name, start_date) "
            + "VALUES ('%s', 'Sentetik', '2026-01-01')").formatted(physician.accountId(), patientId));

        database().asAdministrator("PERFORM patient_delete(?, 'Sentetik silme nedeni')", patientId);

        assertThat(reportCount()).isZero();
        assertThat(database().admin().sql("SELECT count(*) FROM patient_medications WHERE patient_id = ?").param(patientId)
            .query(Long.class).single()).isZero();
        assertThat(database().admin().sql("SELECT count(*) FROM medical_report_files f "
            + "WHERE NOT EXISTS (SELECT 1 FROM medical_reports r WHERE r.id = f.report_id)").query(Long.class).single()).isZero();
        read(path(), physicianToken).andExpect(status().isNotFound());
    }

    private static void assertRejected(String statements, String state) {
        assertThatThrownBy(() -> inTransaction(statements)).isInstanceOfSatisfying(SQLException.class, failure ->
            assertThat(failure.getSQLState()).as(failure.getMessage()).isEqualTo(state));
    }
}
