package org.hmscommunity.security;

import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.net.URI;
import java.util.stream.Collectors;
import org.hmscommunity.common.web.ApiProblems;
import org.hmscommunity.security.audit.PermissionDeniedAuditor;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ProblemDetail;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.authorization.AuthorityAuthorizationDecision;
import org.springframework.security.authorization.AuthorizationDeniedException;
import org.springframework.security.core.GrantedAuthority;
import org.springframework.security.core.AuthenticationException;
import org.springframework.security.web.AuthenticationEntryPoint;
import org.springframework.security.web.access.AccessDeniedHandler;
import org.springframework.stereotype.Component;

/**
 * Güvenlik filtre zincirinde oluşan reddetmeleri OpenAPI {@code Problem} biçiminde yazar.
 * Kimliği doğrulanmamış istekler için HTTP 401, kimliği doğrulanmış ancak rolü yetmeyen
 * istekler için HTTP 403 döndürür.
 */
@Component
public class SecurityProblemHandler implements AuthenticationEntryPoint, AccessDeniedHandler {

    private final ObjectMapper objectMapper;
    private final ObjectProvider<PermissionDeniedAuditor> deniedAuditor;

    public SecurityProblemHandler(ObjectMapper objectMapper, ObjectProvider<PermissionDeniedAuditor> deniedAuditor) {
        this.objectMapper = objectMapper;
        this.deniedAuditor = deniedAuditor;
    }

    @Override
    public void commence(HttpServletRequest request, HttpServletResponse response,
            AuthenticationException authException) throws IOException {
        response.setHeader(HttpHeaders.WWW_AUTHENTICATE, "Bearer");
        write(request, response, ApiProblems.of(HttpStatus.UNAUTHORIZED, "UNAUTHENTICATED",
            "Authentication required", "A valid bearer token is required to access this resource."));
    }

    @Override
    public void handle(HttpServletRequest request, HttpServletResponse response,
            AccessDeniedException accessDeniedException) throws IOException {
        // US-03 (#334): a 401 (commence) is never recorded; every 403 to a signed-in user is, once.
        deniedAuditor.ifAvailable(auditor -> auditor.denied(request, requiredPermissions(accessDeniedException), null));
        write(request, response, ApiProblems.of(HttpStatus.FORBIDDEN, "ACCESS_DENIED",
            "Access denied", "Your role is not permitted to perform this action."));
    }

    /** A 403 decided outside the authorization rules, e.g. a temporary password (#341). */
    public void forbidden(HttpServletRequest request, HttpServletResponse response, ProblemDetail problem) throws IOException {
        deniedAuditor.ifAvailable(auditor -> auditor.denied(request, null, String.valueOf(problem.getProperties() == null
            ? "FORBIDDEN" : problem.getProperties().getOrDefault("code", "FORBIDDEN"))));
        write(request, response, problem);
    }

    /**
     * The permission(s) the matched rule required, from the authorization decision: one code, or the alternatives of
     * {@code hasAnyAuthority} separated by commas. {@code null} when unknown, e.g. for routes denied to everyone.
     */
    static String requiredPermissions(AccessDeniedException denied) {
        if (!(denied instanceof AuthorizationDeniedException authorization)
                || !(authorization.getAuthorizationResult() instanceof AuthorityAuthorizationDecision decision)) {
            return null;
        }
        String codes = decision.getAuthorities().stream().map(GrantedAuthority::getAuthority)
            .filter(authority -> !authority.startsWith("ROLE_"))
            .sorted().collect(Collectors.joining(","));
        return codes.isEmpty() ? null : codes;
    }

    void write(HttpServletRequest request, HttpServletResponse response, ProblemDetail problem) throws IOException {
        try {
            problem.setInstance(URI.create(request.getRequestURI()));
        } catch (IllegalArgumentException malformedPath) {
            // Bozuk bir yol, 401/403 yanıtını 500'e çevirmemeli; bu durumda instance alanı boş bırakılır.
        }
        response.setStatus(problem.getStatus());
        response.setContentType(MediaType.APPLICATION_PROBLEM_JSON_VALUE);
        objectMapper.writeValue(response.getOutputStream(), problem);
    }
}
