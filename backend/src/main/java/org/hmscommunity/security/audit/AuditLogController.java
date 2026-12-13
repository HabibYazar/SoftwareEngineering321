package org.hmscommunity.security.audit;

import java.time.LocalDate;
import java.util.List;
import org.hmscommunity.security.AuthenticatedStaff;
import org.hmscommunity.security.audit.AuditLogReader.AuditActionInfo;
import org.hmscommunity.security.audit.AuditLogReader.AuditLogPage;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * US-04 (#154): denetim kayıtlarını yalnızca okuma uç noktaları. Erişim güvenlik zincirinde
 * {@code AUDIT_LOG_VIEW} iznine bağlıdır; kayıtları değiştiren veya silen bir uç nokta yoktur (#145).
 */
@RestController
class AuditLogController {

    private final AuditLogQueryService auditLog;

    AuditLogController(AuditLogQueryService auditLog) {
        this.auditLog = auditLog;
    }

    @GetMapping("/api/v1/audit-events")
    AuditLogPage search(@RequestParam(required = false) String username,
            @RequestParam(required = false) String action,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to,
            @RequestParam(required = false) Integer limit,
            @RequestParam(required = false) Integer offset,
            @AuthenticationPrincipal AuthenticatedStaff actor) {
        return auditLog.search(username, action, from, to, limit, offset, actor);
    }

    @GetMapping("/api/v1/audit-actions")
    List<AuditActionInfo> actions() {
        return auditLog.actions();
    }
}
