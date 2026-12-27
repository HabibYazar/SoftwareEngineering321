package org.hmscommunity.security.authentication;

/** OpenAPI {@code ChangeOwnPasswordRequest}. Passwords are never logged: {@link #toString()} masks them. */
public record ChangePasswordRequest(String currentPassword, String newPassword) {

    @Override
    public String toString() {
        return "ChangePasswordRequest[currentPassword=[PROTECTED], newPassword=[PROTECTED]]";
    }
}
