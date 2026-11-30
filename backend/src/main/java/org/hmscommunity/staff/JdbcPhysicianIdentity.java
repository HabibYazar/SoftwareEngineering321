package org.hmscommunity.staff;

import java.util.Optional;
import java.util.UUID;
import org.hmscommunity.common.persistence.DatabaseAccess;
import org.springframework.stereotype.Repository;

/** {@link PhysicianIdentity} için PostgreSQL uygulaması. */
@Repository
class JdbcPhysicianIdentity implements PhysicianIdentity {

    private final DatabaseAccess database;

    JdbcPhysicianIdentity(DatabaseAccess database) {
        this.database = database;
    }

    @Override
    public Optional<UUID> physicianIdOf(UUID accountId) {
        return database.jdbc().sql("""
                SELECT s.id
                FROM user_accounts a
                JOIN staff_members s ON s.id = a.staff_member_id
                JOIN roles r ON r.id = s.role_id
                WHERE a.id = ? AND a.status = 'ACTIVE' AND r.code = 'Physician'
                """)
            .param(accountId)
            .query(UUID.class)
            .optional();
    }
}
