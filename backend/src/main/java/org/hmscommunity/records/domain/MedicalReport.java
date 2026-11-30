package org.hmscommunity.records.domain;

import java.time.Instant;
import java.time.LocalDate;
import java.util.UUID;

/**
 * Hekimin düzenlediği tıbbi rapor (US-17.3); oluşturulduktan sonra değiştirilemez.
 *
 * @param content rapor metni; yalnızca PDF eki varsa {@code null}
 * @param attachment PDF ekinin bilgisi; ek yoksa {@code null}
 */
public record MedicalReport(UUID id, UUID patientId, ReportType type, String title, LocalDate reportDate, String content,
        UUID authorId, String authorName, Attachment attachment, Instant createdAt) {

    public record Attachment(String fileName, int size, String sha256) {
    }
}
