package org.hmscommunity.staff;

import java.util.Optional;
import java.util.UUID;
import org.hmscommunity.common.persistence.DatabaseAccess;
import org.springframework.stereotype.Repository;

/** {@link StaffIdentity} için PostgreSQL uygulaması. */
@Repository
class JdbcStaffIdentity implements StaffIdentity {

    private final DatabaseAccess database;

    JdbcStaffIdentity(DatabaseAccess database) {
        this.database = database;
    }

    @Override
    public Optional<UUID> staffMemberIdOf(UUID accountId) {
        return database.jdbc().sql("SELECT staff_member_id FROM user_accounts WHERE id = ? AND status = 'ACTIVE'")
            .param(accountId).query(UUID.class).optional();
    }
}
