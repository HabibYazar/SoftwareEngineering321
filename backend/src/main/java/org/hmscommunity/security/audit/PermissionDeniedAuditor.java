package org.hmscommunity.security.audit;

import jakarta.servlet.http.HttpServletRequest;
import org.hmscommunity.common.web.AccessDeniedReporter;
import org.hmscommunity.security.authentication.StaffAuthenticationToken;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Component;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;

/**
 * US-03 (#334): records every HTTP 403 answered to a signed-in user as one {@code PERMISSION_DENIED} event with result
 * DENIED. Anonymous requests get 401 and are not recorded here. A failure to write is logged without request details
 * and never changes the 403 answer.
 */
@Component
public class PermissionDeniedAuditor implements AccessDeniedReporter {

    /** Keeps the details well inside the 8 KB limit of audit_write. */
    static final int MAX_PATH = 300;
    private static final String MARKER = PermissionDeniedAuditor.class.getName() + ".recorded";
    private static final Logger log = LoggerFactory.getLogger(PermissionDeniedAuditor.class);

    private final AuditService audit;

    public PermissionDeniedAuditor(AuditService audit) {
        this.audit = audit;
    }

    @Override
    public void denied(String missingPermission, String reason) {
        if (RequestContextHolder.getRequestAttributes() instanceof ServletRequestAttributes attributes) {
            denied(attributes.getRequest(), missingPermission, reason);
        }
    }

    /** Records the denial of {@code request}; a request is recorded at most once. */
    public void denied(HttpServletRequest request, String missingPermission, String reason) {
        Authentication authentication = SecurityContextHolder.getContext().getAuthentication();
        if (!(authentication instanceof StaffAuthenticationToken staff) || request.getAttribute(MARKER) != null) {
            return;
        }
        request.setAttribute(MARKER, Boolean.TRUE);
        try {
            audit.permissionDenied(staff.getPrincipal(), request.getMethod(), path(request), missingPermission, reason);
        } catch (RuntimeException failure) {
            log.warn("The PERMISSION_DENIED audit event could not be written ({})", failure.getClass().getSimpleName());
        }
    }

    /** Request path without query string or context path, cut to {@link #MAX_PATH} characters. */
    static String path(HttpServletRequest request) {
        String uri = request.getRequestURI();
        String context = request.getContextPath();
        String path = context != null && !context.isEmpty() && uri.startsWith(context) ? uri.substring(context.length()) : uri;
        int query = path.indexOf('?');
        if (query >= 0) {
            path = path.substring(0, query);
        }
        return path.length() > MAX_PATH ? path.substring(0, MAX_PATH) : path;
    }
}
