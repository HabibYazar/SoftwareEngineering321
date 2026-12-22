package org.hmscommunity.security.authentication;

import java.time.Instant;
import java.util.List;
import org.hmscommunity.security.StaffRole;

/**
 * OpenAPI {@code CurrentSession}: oturum sahibi, rolü, oturumun bitişi ve rolün istek anındaki izin kodları.
 * Erişim tokenı yanıta konmaz.
 */
public record CurrentSession(String username, StaffRole role, Instant expiresAt, List<String> permissions) {

    public CurrentSession {
        permissions = List.copyOf(permissions);
    }
}
