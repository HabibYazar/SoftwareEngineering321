package org.hmscommunity.security.audit;

import com.fasterxml.jackson.annotation.JsonUnwrapped;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.Arrays;
import java.util.List;
import java.util.Locale;
import org.hmscommunity.common.export.XlsxSheet;
import org.hmscommunity.common.export.XlsxSheet.Column;
import org.hmscommunity.security.audit.AuditLogQueryService.AuditEventDetails;
import org.hmscommunity.security.audit.AuditLogReader.AuditLogEntry;
import org.springframework.stereotype.Component;

/** Denetim olaylarını JSON veya .xlsx dosyasına çevirir; ayrıntılar {@link AuditDetailMasker} kurallarıyla gizlenmiştir. */
@Component
class AuditLogExporter {

    private static final DateTimeFormatter LOCAL_TIME = DateTimeFormatter.ofPattern("d MMM yyyy, HH:mm:ss '(UTC'xxx')'", Locale.ENGLISH);
    private static final DateTimeFormatter FILE_TIME = DateTimeFormatter.ofPattern("yyyyMMdd-HHmmss", Locale.ROOT);

    private final ObjectMapper json;
    private final Clock clock;

    AuditLogExporter(ObjectMapper json, Clock clock) {
        this.json = json;
        this.clock = clock;
    }

    enum Format {
        JSON, XLSX;

        String extension() {
            return name().toLowerCase(Locale.ROOT);
        }
    }

    String fileName(Format format, ZoneId zone) {
        return "audit-log-" + FILE_TIME.format(clock.instant().atZone(zone)) + "." + format.extension();
    }

    byte[] write(Format format, List<AuditEventDetails> events, ZoneId zone) {
        return format == Format.JSON ? json(events, zone) : xlsx(events, zone);
    }

    private byte[] json(List<AuditEventDetails> events, ZoneId zone) {
        try {
            return json.writerWithDefaultPrettyPrinter().writeValueAsBytes(new JsonExport(clock.instant(), zone.getId(), events.size(),
                events.stream().map(event -> new JsonEvent(LOCAL_TIME.format(event.event().occurredAt().atZone(zone)), event)).toList()));
        } catch (JsonProcessingException ex) {
            throw new IllegalStateException("Audit export cannot be serialized", ex);
        }
    }

    private static byte[] xlsx(List<AuditEventDetails> events, ZoneId zone) {
        List<Column> columns = List.of(new Column("Event ID", 12), new Column("Timestamp (" + zone.getId() + ")", 25),
            new Column("Timestamp (UTC)", 27), new Column("User", 22), new Column("Role", 17), new Column("Action", 34),
            new Column("Action Code", 26), new Column("Module", 14), new Column("Entity Type", 22), new Column("Entity ID", 38),
            new Column("Status", 11), new Column("Source", 10), new Column("Details", 80));
        List<List<Object>> rows = events.stream().map(event -> {
            AuditLogEntry entry = event.event();
            return Arrays.<Object>asList(entry.id(), entry.occurredAt().atZone(zone).toLocalDateTime(), entry.occurredAt().toString(),
                entry.actor(), entry.actorRole(), entry.description(), entry.action(), entry.category(), entry.entityType(),
                entry.entityId(), entry.result(), entry.source(), AuditDetailMasker.summary(event.details()));
        }).toList();
        return XlsxSheet.write("Audit Log", columns, rows);
    }

    /** OpenAPI {@code AuditExport}. */
    record JsonExport(Instant exportedAt, String timeZone, int count, List<JsonEvent> events) {
    }

    record JsonEvent(String occurredAtLocal, @JsonUnwrapped AuditEventDetails event) {
    }
}
