package org.hmscommunity.records.api;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.UUID;
import org.hmscommunity.records.application.MedicalReportInput;
import org.hmscommunity.records.application.MedicalReportService;
import org.hmscommunity.records.application.MedicalReportService.Download;
import org.hmscommunity.records.application.UploadedFile;
import org.hmscommunity.security.AuthenticatedStaff;
import org.springframework.http.CacheControl;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestPart;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

/** US-17.3 (#133): tıbbi rapor uç noktaları. */
@RestController
@RequestMapping("/api/v1/patients/{patientId}/reports")
class MedicalReportController {

    private final MedicalReportService reports;

    MedicalReportController(MedicalReportService reports) {
        this.reports = reports;
    }

    /** Kronolojik liste (en eski önce). */
    @GetMapping
    List<MedicalReportResponse> list(@PathVariable UUID patientId, @AuthenticationPrincipal AuthenticatedStaff actor) {
        return reports.list(patientId, actor).stream().map(MedicalReportResponse::from).toList();
    }

    @PostMapping(consumes = MediaType.APPLICATION_JSON_VALUE)
    @ResponseStatus(HttpStatus.CREATED)
    MedicalReportResponse create(@PathVariable UUID patientId, @RequestBody MedicalReportInput input,
            @AuthenticationPrincipal AuthenticatedStaff actor) {
        return MedicalReportResponse.from(reports.create(patientId, input, null, actor));
    }

    /** {@code report} parçası application/json, {@code file} parçası application/pdf olmalıdır. */
    @PostMapping(consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    @ResponseStatus(HttpStatus.CREATED)
    MedicalReportResponse upload(@PathVariable UUID patientId, @RequestPart("report") MedicalReportInput input,
            @RequestPart("file") MultipartFile file, @AuthenticationPrincipal AuthenticatedStaff actor) throws IOException {
        UploadedFile upload = new UploadedFile(file.getOriginalFilename(), file.getContentType(), file.getBytes());
        return MedicalReportResponse.from(reports.create(patientId, input, upload, actor));
    }

    @GetMapping("/{reportId}")
    MedicalReportResponse get(@PathVariable UUID patientId, @PathVariable UUID reportId,
            @AuthenticationPrincipal AuthenticatedStaff actor) {
        return MedicalReportResponse.from(reports.get(patientId, reportId, actor));
    }

    /** Dosya hiçbir zaman uygulamanın kaynağında (origin) satır içi gösterilmez; ek olarak indirilir. */
    @GetMapping("/{reportId}/file")
    ResponseEntity<byte[]> download(@PathVariable UUID patientId, @PathVariable UUID reportId,
            @AuthenticationPrincipal AuthenticatedStaff actor) {
        Download download = reports.download(patientId, reportId, actor);
        return ResponseEntity.ok()
            .contentType(MediaType.APPLICATION_PDF)
            .cacheControl(CacheControl.noStore())
            .header(HttpHeaders.CONTENT_DISPOSITION, ContentDisposition.attachment()
                .filename(download.fileName(), StandardCharsets.UTF_8).build().toString())
            .header("Content-Security-Policy", "sandbox; default-src 'none'")
            .body(download.content());
    }
}
