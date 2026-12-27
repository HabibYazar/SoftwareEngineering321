package org.hmscommunity.security.authentication;

import java.time.Instant;
import org.hmscommunity.security.StaffRole;

/**
 * OpenAPI {@code LoginResponse}: erişim tokenı, token tipi, rol ve tokenın geçerlilik bitiş zamanı.
 * {@code passwordChangeRequired}: parola geçici; istemci yalnızca parola değiştirme ekranını gösterir (#341).
 */
public record LoginResponse(String accessToken, String tokenType, StaffRole role, Instant expiresAt,
        boolean passwordChangeRequired) {

    static LoginResponse from(IssuedAccessToken token) {
        return new LoginResponse(token.value(), "Bearer", token.staff().role(), token.expiresAt(),
            token.passwordChangeRequired());
    }

    /** Ham tokenın loglara sızmaması için toString maskelenir. */
    @Override
    public String toString() {
        return "LoginResponse[accessToken=[PROTECTED], tokenType=" + tokenType + ", role=" + role
            + ", expiresAt=" + expiresAt + ", passwordChangeRequired=" + passwordChangeRequired + "]";
    }
}
