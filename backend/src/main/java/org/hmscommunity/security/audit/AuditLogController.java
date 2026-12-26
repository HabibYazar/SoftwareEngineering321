package org.hmscommunity.security.audit;

import java.time.Clock;
import java.time.LocalDate;
import java.util.Arrays;
import java.util.List;
import org.hmscommunity.common.web.FieldViolation;
import org.hmscommunity.common.web.RequestValidationException;
import org.hmscommunity.security.AuthenticatedStaff;
import org.hmscommunity.security.audit.AuditLogExporter.Format;
import org.hmscommunity.security.audit.AuditLogQueryService.AuditActivity;
import org.hmscommunity.security.audit.AuditLogQueryService.AuditEventDetails;
import org.hmscommunity.security.audit.AuditLogQueryService.AuditFilters;
import org.hmscommunity.security.audit.AuditLogReader.AuditActionInfo;
import org.hmscommunity.security.audit.AuditLogReader.AuditLogPage;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * US-04 (#154): denetim kayıtlarını yalnızca okuma uç noktaları. Erişim güvenlik zincirinde
 * {@code AUDIT_LOG_VIEW} iznine bağlıdır; kayıtları değiştiren veya silen bir uç nokta yoktur (#145).
 */
@RestController
class AuditLogController {

    private static final MediaType XLSX = MediaType.parseMediaType("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");

    private final AuditLogQueryService auditLog;
    private final AuditLogExporter exporter;
    private final Clock clock;

    AuditLogController(AuditLogQueryService auditLog, AuditLogExporter exporter, Clock clock) {
        this.auditLog = auditLog;
        this.exporter = exporter;
        this.clock = clock;
    }

    /** @param module eylem kataloğunun kategorisi (ör. {@code AUTH}); @param query kullanıcı, eylem ve kayıtta aranan sözcük */
    @GetMapping("/api/v1/audit-events")
    AuditLogPage search(@RequestParam(required = false) String username,
            @RequestParam(required = false) String role,
            @RequestParam(required = false) String action,
            @RequestParam(required = false) String module,
            @RequestParam(required = false) String entityType,
            @RequestParam(required = false) String result,
            @RequestParam(required = false) String query,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to,
            @RequestParam(required = false) String sort,
            @RequestParam(required = false) Integer limit,
            @RequestParam(required = false) Integer offset,
            @AuthenticationPrincipal AuthenticatedStaff actor) {
        return auditLog.search(new AuditFilters(username, role, action, module, entityType, result, query, from, to, sort),
            limit, offset, actor);
    }

    /** Son 24 saatin grafiği için sayılar; ekran bunun için olayları sayfa sayfa okumaz (#152). */
    @GetMapping("/api/v1/audit-events/activity")
    AuditActivity activity(@AuthenticationPrincipal AuthenticatedStaff actor) {
        return auditLog.activity(clock.instant(), actor);
    }

    @GetMapping("/api/v1/audit-events/{eventId}")
    AuditEventDetails find(@PathVariable long eventId, @AuthenticationPrincipal AuthenticatedStaff actor) {
        return auditLog.find(eventId, actor);
    }

    /** Ölçütlere uyan tüm olaylar veya {@code ids} ile seçilenler; dışa aktarma da loglanır. */
    @GetMapping("/api/v1/audit-events/export")
    ResponseEntity<byte[]> export(@RequestParam(defaultValue = "json") String format,
            @RequestParam(required = false) List<Long> ids,
            @RequestParam(required = false) String username,
            @RequestParam(required = false) String role,
            @RequestParam(required = false) String action,
            @RequestParam(required = false) String module,
            @RequestParam(required = false) String entityType,
            @RequestParam(required = false) String result,
            @RequestParam(required = false) String query,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to,
            @RequestParam(required = false) String sort,
            @AuthenticationPrincipal AuthenticatedStaff actor) {
        Format type = Arrays.stream(Format.values()).filter(value -> value.extension().equals(format)).findFirst()
            .orElseThrow(() -> new RequestValidationException(List.of(new FieldViolation("format", "Unknown", "must be json or xlsx"))));
        List<AuditEventDetails> events = auditLog.export(
            new AuditFilters(username, role, action, module, entityType, result, query, from, to, sort), ids, actor);
        return ResponseEntity.ok()
            .contentType(type == Format.JSON ? MediaType.APPLICATION_JSON : XLSX)
            .header(HttpHeaders.CONTENT_DISPOSITION, ContentDisposition.attachment()
                .filename(exporter.fileName(type, auditLog.zone())).build().toString())
            .body(exporter.write(type, events, auditLog.zone()));
    }

    @GetMapping("/api/v1/audit-actions")
    List<AuditActionInfo> actions() {
        return auditLog.actions();
    }

    @GetMapping("/api/v1/audit-entity-types")
    List<String> entityTypes() {
        return auditLog.entityTypes();
    }
}
