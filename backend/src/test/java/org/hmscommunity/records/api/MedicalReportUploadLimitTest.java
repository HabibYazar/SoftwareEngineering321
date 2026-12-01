package org.hmscommunity.records.api;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.util.UUID;
import org.hmscommunity.security.StaffRole;
import org.hmscommunity.testsupport.ApiTestSupport;
import org.hmscommunity.testsupport.SyntheticPdf;
import org.hmscommunity.testsupport.SyntheticStaff;
import org.hmscommunity.testsupport.TestDoublesConfiguration;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.context.annotation.Import;

/**
 * Yükleme sınırları gerçek Tomcat ile sınanır; MockMvc çok parçalı isteği kendisi ayrıştırdığı için
 * spring.servlet.multipart sınırlarını uygulamaz.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@Import(TestDoublesConfiguration.class)
class MedicalReportUploadLimitTest {

    private static final String BOUNDARY = "sentetik-sinir";

    @LocalServerPort int port;
    private final HttpClient http = HttpClient.newHttpClient();

    private HttpResponse<String> send(HttpRequest.Builder request) throws Exception {
        return http.send(request.build(), HttpResponse.BodyHandlers.ofString());
    }

    private String token() throws Exception {
        HttpResponse<String> response = send(HttpRequest.newBuilder(URI.create("http://localhost:" + port + "/api/v1/auth/login"))
            .header("Content-Type", "application/json")
            .POST(HttpRequest.BodyPublishers.ofString(
                ApiTestSupport.loginJson(SyntheticStaff.username(StaffRole.PHYSICIAN), SyntheticStaff.PASSWORD))));
        return new com.fasterxml.jackson.databind.ObjectMapper().readTree(response.body()).get("accessToken").asText();
    }

    private HttpResponse<String> upload(byte[] file, String token) throws Exception {
        HttpRequest.Builder request = HttpRequest.newBuilder(
                URI.create("http://localhost:" + port + "/api/v1/patients/" + UUID.randomUUID() + "/reports"))
            .header("Content-Type", "multipart/form-data; boundary=" + BOUNDARY)
            .POST(HttpRequest.BodyPublishers.ofByteArray(multipart(file)));
        if (token != null) {
            request.header("Authorization", ApiTestSupport.bearer(token));
        }
        return send(request);
    }

    private static byte[] multipart(byte[] file) throws IOException {
        ByteArrayOutputStream body = new ByteArrayOutputStream();
        body.write(("--" + BOUNDARY + "\r\nContent-Disposition: form-data; name=\"report\"\r\n"
            + "Content-Type: application/json\r\n\r\n"
            + "{\"type\":\"OTHER\",\"title\":\"Sentetik\",\"reportDate\":\"2026-01-01\"}\r\n--" + BOUNDARY
            + "\r\nContent-Disposition: form-data; name=\"file\"; filename=\"rapor.pdf\"\r\n"
            + "Content-Type: application/pdf\r\n\r\n").getBytes(StandardCharsets.UTF_8));
        body.write(file);
        body.write(("\r\n--" + BOUNDARY + "--\r\n").getBytes(StandardCharsets.UTF_8));
        return body.toByteArray();
    }

    @Test
    void filesAboveTheLimitGet413WithTheContractCode() throws Exception {
        String token = token();

        for (int size : new int[] {5 * 1024 * 1024 + 1, 8 * 1024 * 1024}) {
            HttpResponse<String> response = upload(SyntheticPdf.ofSize(size), token);
            assertThat(response.statusCode()).as("%d bytes", size).isEqualTo(413);
            assertThat(response.headers().firstValue("Content-Type")).hasValueSatisfying(type ->
                assertThat(type).startsWith("application/problem+json"));
            assertThat(response.body()).contains("FILE_TOO_LARGE");
        }
    }

    /** Sınırdaki dosya Tomcat'ten geçer; veritabanısız hesabın hekim kaydı olmadığından 403 iş kuralına ulaşır. */
    @Test
    void fileAtTheLimitReachesTheApplication() throws Exception {
        assertThat(upload(SyntheticPdf.ofSize(5 * 1024 * 1024), token()).statusCode()).isEqualTo(403);
    }

    @Test
    void anonymousUploadsAreRejectedBeforeTheBodyIsProcessed() throws Exception {
        assertThat(upload(SyntheticPdf.minimal(), null).statusCode()).isEqualTo(401);
        assertThat(upload(SyntheticPdf.ofSize(8 * 1024 * 1024), null).statusCode()).isEqualTo(401);
    }
}
