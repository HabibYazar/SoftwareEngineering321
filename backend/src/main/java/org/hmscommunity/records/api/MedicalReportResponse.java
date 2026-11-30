package org.hmscommunity.records.api;

import com.fasterxml.jackson.annotation.JsonInclude;
import java.time.Instant;
import java.time.LocalDate;
import java.util.UUID;
import org.hmscommunity.records.domain.MedicalReport;
import org.hmscommunity.records.domain.MedicalReport.Attachment;
import org.hmscommunity.records.domain.ReportType;

/** OpenAPI {@code MedicalReport}; listede {@code content} yer almaz. */
@JsonInclude(JsonInclude.Include.NON_NULL)
public record MedicalReportResponse(UUID id, ReportType type, String title, LocalDate reportDate, String content,
        UUID authorId, String authorName, AttachmentResponse attachment, Instant createdAt) {

    public record AttachmentResponse(String fileName, int size, String sha256) {
    }

    static MedicalReportResponse from(MedicalReport report) {
        Attachment file = report.attachment();
        return new MedicalReportResponse(report.id(), report.type(), report.title(), report.reportDate(), report.content(),
            report.authorId(), report.authorName(),
            file == null ? null : new AttachmentResponse(file.fileName(), file.size(), file.sha256()), report.createdAt());
    }
}
