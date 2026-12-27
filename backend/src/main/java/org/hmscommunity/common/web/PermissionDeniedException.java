package org.hmscommunity.common.web;

import org.springframework.http.HttpStatus;

/**
 * The database refused the operation for the signed-in user (HA403, HC002). The response is the generic 403
 * ACCESS_DENIED problem; the missing permission or the reason is kept only for the audit log (#334).
 */
public class PermissionDeniedException extends ApiException {

    private final String missingPermission;
    private final String reason;

    public PermissionDeniedException(String missingPermission, String reason) {
        super(HttpStatus.FORBIDDEN, "ACCESS_DENIED", "Access denied", "Your role is not permitted to perform this action.");
        this.missingPermission = missingPermission;
        this.reason = reason;
    }

    public String missingPermission() {
        return missingPermission;
    }

    public String reason() {
        return reason;
    }
}
