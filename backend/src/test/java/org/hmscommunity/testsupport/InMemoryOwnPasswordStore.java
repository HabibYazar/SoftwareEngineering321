package org.hmscommunity.testsupport;

import org.hmscommunity.security.AuthenticatedStaff;
import org.hmscommunity.security.authentication.OwnPasswordStore;

/** Test double of {@code auth_change_own_password} for database-free tests (#341). */
public class InMemoryOwnPasswordStore implements OwnPasswordStore {

    private final InMemoryStaffAccountDirectory accounts;
    private final InMemoryStaffSessionStore sessions;

    public InMemoryOwnPasswordStore(InMemoryStaffAccountDirectory accounts, InMemoryStaffSessionStore sessions) {
        this.accounts = accounts;
        this.sessions = sessions;
    }

    @Override
    public void change(AuthenticatedStaff actor, String newPasswordHash) {
        sessions.passwordChanged(accounts.replacePassword(actor.accountId(), newPasswordHash), actor.sessionId());
    }
}
