package org.hmscommunity.common.persistence;

import java.util.UUID;
import org.hmscommunity.common.IntegrationPendingException;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

/**
 * JDBC adaptörlerinin veritabanına tek giriş noktası.
 *
 * <p>Veritabanı yapılandırılmamışsa ({@code HMS_DB_URL} yok) adaptör çağrıları veri uydurmadan
 * HTTP 503 ({@code INTEGRATION_PENDING}) ile sonuçlanır; böylece her modül için ayrı bir yedek
 * (fallback) sınıf yazmak gerekmez.
 */
@Component
public class DatabaseAccess {

    private final ObjectProvider<JdbcClient> jdbcClient;
    private final ObjectProvider<DatabaseActorContext> actorContext;

    public DatabaseAccess(ObjectProvider<JdbcClient> jdbcClient, ObjectProvider<DatabaseActorContext> actorContext) {
        this.jdbcClient = jdbcClient;
        this.actorContext = actorContext;
    }

    public JdbcClient jdbc() {
        JdbcClient jdbc = jdbcClient.getIfAvailable();
        if (jdbc == null) {
            throw new IntegrationPendingException("database (HMS_DB_URL)");
        }
        return jdbc;
    }

    /** Yazmadan önce, aynı işlemde (transaction) işlemi yapan hesabı ve oturumu veritabanına bildirir. */
    public void bind(UUID accountId, UUID sessionId) {
        DatabaseActorContext context = actorContext.getIfAvailable();
        if (context == null) {
            throw new IntegrationPendingException("database (HMS_DB_URL)");
        }
        context.bind(accountId, sessionId);
    }
}
