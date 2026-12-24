package org.hmscommunity.security.authentication;

import org.hmscommunity.security.AuthenticatedStaff;

/**
 * US-01 (#341): stores the signed-in staff member's new password hash through {@code auth_change_own_password} (V2).
 * The database clears the temporary-password mark, keeps the current session, ends every other session of the account
 * ({@code PASSWORD_CHANGED}) and writes {@code ACCOUNT_PASSWORD_CHANGED} in the same transaction. Only the BCrypt hash
 * is ever passed in.
 */
public interface OwnPasswordStore {

    void change(AuthenticatedStaff actor, String newPasswordHash);
}
