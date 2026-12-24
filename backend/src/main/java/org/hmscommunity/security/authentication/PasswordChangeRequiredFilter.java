package org.hmscommunity.security.authentication;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.util.Set;
import org.hmscommunity.common.web.ApiProblems;
import org.hmscommunity.security.SecurityProblemHandler;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.web.filter.OncePerRequestFilter;

/**
 * US-01 (#341): while the signed-in account has a temporary password, every operation except the password change,
 * logout and reading the own session returns 403 {@code PASSWORD_CHANGE_REQUIRED}. Reading the own session stays open
 * because it returns only the session's role and permissions, which the client needs to show the change screen.
 * Runs after {@link BearerTokenAuthenticationFilter}; like it, not a Spring bean.
 */
public class PasswordChangeRequiredFilter extends OncePerRequestFilter {

    private static final Set<String> ALLOWED = Set.of(
        "PUT /api/v1/auth/password", "POST /api/v1/auth/logout", "GET /api/v1/auth/session",
        "POST /api/v1/auth/login", "GET /api/v1/health");

    private final SecurityProblemHandler problems;

    public PasswordChangeRequiredFilter(SecurityProblemHandler problems) {
        this.problems = problems;
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        Authentication authentication = SecurityContextHolder.getContext().getAuthentication();
        if (authentication instanceof StaffAuthenticationToken staff && staff.passwordChangeRequired()
                && !ALLOWED.contains(request.getMethod() + " " + path(request))) {
            problems.forbidden(request, response, ApiProblems.of(HttpStatus.FORBIDDEN, "PASSWORD_CHANGE_REQUIRED",
                "Password change required", "Change your temporary password before using the application."));
            return;
        }
        chain.doFilter(request, response);
    }

    private static String path(HttpServletRequest request) {
        String path = request.getRequestURI().substring(request.getContextPath().length());
        return path.length() > 1 && path.endsWith("/") ? path.substring(0, path.length() - 1) : path;
    }
}
