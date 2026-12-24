package org.hmscommunity.security.authentication;

import org.hmscommunity.common.persistence.ConditionalOnDatabase;
import org.hmscommunity.common.persistence.DatabaseActorContext;
import org.hmscommunity.security.AuthenticatedStaff;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;

/** {@link OwnPasswordStore} on PostgreSQL: the actor context and the change run in one transaction. */
@Repository
@ConditionalOnDatabase
class JdbcOwnPasswordStore implements OwnPasswordStore {

    private final JdbcClient jdbc;
    private final DatabaseActorContext actorContext;

    JdbcOwnPasswordStore(JdbcClient jdbc, DatabaseActorContext actorContext) {
        this.jdbc = jdbc;
        this.actorContext = actorContext;
    }

    @Override
    @Transactional
    public void change(AuthenticatedStaff actor, String newPasswordHash) {
        actorContext.bind(actor.accountId(), actor.sessionId());
        jdbc.sql("SELECT auth_change_own_password(?)").param(newPasswordHash).query((row, rowNumber) -> Boolean.TRUE).single();
    }
}
