package org.hmscommunity.security.authentication;

import org.hmscommunity.common.web.ApiException;
import org.springframework.http.HttpStatus;

/**
 * The current password given for an own password change is wrong. 400 rather than 401: the session stays valid and
 * the client must not sign the user out.
 */
public class CurrentPasswordInvalidException extends ApiException {

    public CurrentPasswordInvalidException() {
        super(HttpStatus.BAD_REQUEST, "CURRENT_PASSWORD_INVALID", "Current password is incorrect",
            "The current password is incorrect. The password was not changed.");
    }
}
