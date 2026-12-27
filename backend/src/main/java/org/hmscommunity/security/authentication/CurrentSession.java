package org.hmscommunity.security.authentication;

import java.time.Instant;
import java.util.List;
import org.hmscommunity.security.StaffRole;

/**
 * OpenAPI {@code CurrentSession}: oturum sahibi, rolü, oturumun bitişi ve rolün istek anındaki izin kodları.
 * Erişim tokenı yanıta konmaz. {@code passwordChangeRequired}: parola geçici (#341); yenilemeden sonra da zorunlu
 * değiştirme ekranı geri yüklenir.
 */
public record CurrentSession(String username, StaffRole role, Instant expiresAt, List<String> permissions,
        boolean passwordChangeRequired) {

    public CurrentSession {
        permissions = List.copyOf(permissions);
    }
}
