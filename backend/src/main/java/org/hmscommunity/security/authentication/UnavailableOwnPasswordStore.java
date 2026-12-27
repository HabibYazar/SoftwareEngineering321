package org.hmscommunity.security.authentication;

import org.hmscommunity.common.IntegrationPendingException;
import org.hmscommunity.security.AuthenticatedStaff;
import org.springframework.context.annotation.Fallback;
import org.springframework.stereotype.Component;

/** Fail-closed implementation when no database is configured. */
@Component
@Fallback
class UnavailableOwnPasswordStore implements OwnPasswordStore {

    @Override
    public void change(AuthenticatedStaff actor, String newPasswordHash) {
        throw new IntegrationPendingException("staff accounts (#341)");
    }
}
