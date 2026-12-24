package org.hmscommunity.security.authentication;

import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import org.hmscommunity.common.web.FieldViolation;
import org.hmscommunity.common.web.RequestValidationException;
import org.hmscommunity.security.AuthenticatedStaff;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;

/**
 * US-01 (#341): a staff member changes their own password with the current and a new password.
 *
 * <p>The new password follows the account rules of US-05 (at least 12 characters, at most 72 UTF-8 bytes, the BCrypt
 * limit) and must differ from the current one. A wrong current password changes nothing. The database ends the
 * account's other sessions and writes the audit event; passwords never reach logs, audit details or responses.
 */
@Service
public class OwnPasswordService {

    static final int MIN_PASSWORD_LENGTH = 12;
    static final int MAX_PASSWORD_BYTES = 72;

    private final StaffAccountDirectory accounts;
    private final PasswordEncoder passwordEncoder;
    private final OwnPasswordStore store;

    public OwnPasswordService(StaffAccountDirectory accounts, PasswordEncoder passwordEncoder, OwnPasswordStore store) {
        this.accounts = accounts;
        this.passwordEncoder = passwordEncoder;
        this.store = store;
    }

    public void change(AuthenticatedStaff actor, String currentPassword, String newPassword) {
        List<FieldViolation> violations = new ArrayList<>();
        if (currentPassword == null || currentPassword.isEmpty()) {
            violations.add(new FieldViolation("currentPassword", "NotBlank", "must not be blank"));
        }
        if (newPassword == null || newPassword.isBlank()) {
            violations.add(new FieldViolation("newPassword", "NotBlank", "must not be blank"));
        } else if (newPassword.codePointCount(0, newPassword.length()) < MIN_PASSWORD_LENGTH) {
            violations.add(new FieldViolation("newPassword", "Size", "must be at least " + MIN_PASSWORD_LENGTH + " characters"));
        } else if (newPassword.getBytes(StandardCharsets.UTF_8).length > MAX_PASSWORD_BYTES) {
            violations.add(new FieldViolation("newPassword", "Size", "must be at most " + MAX_PASSWORD_BYTES + " bytes"));
        } else if (newPassword.equals(currentPassword)) {
            violations.add(new FieldViolation("newPassword", "SameAsCurrent", "must differ from the current password"));
        }
        if (!violations.isEmpty()) {
            throw new RequestValidationException(violations);
        }
        StaffAccount account = accounts.findByUsername(actor.username())
            .filter(found -> found.id().equals(actor.accountId()))
            .orElseThrow(CurrentPasswordInvalidException::new);
        if (!passwordEncoder.matches(currentPassword, account.passwordHash())) {
            throw new CurrentPasswordInvalidException();
        }
        store.change(actor, passwordEncoder.encode(newPassword));
    }
}
