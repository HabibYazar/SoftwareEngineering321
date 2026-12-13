package org.hmscommunity.security.audit;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.hmscommunity.common.persistence.DatabaseAccess;
import org.hmscommunity.security.AuthenticatedStaff;
import org.springframework.stereotype.Repository;

/**
 * US-04 (#152, #154): denetim kayıtlarını veritabanının {@code audit_search(...)} fonksiyonuyla okur.
 *
 * <p>Backend rolünün {@code audit_log} tablosunda hiçbir yetkisi yoktur. {@code audit_search} izni
 * ({@code AUDIT_LOG_VIEW}) aktör bağlamından kendisi denetler ve her aramayı {@code AUDIT_LOG_VIEWED} olayı
 * olarak loglar; bu yüzden arama, aktörün bağlandığı bir yazma işleminin içinde yapılır.
 */
@Repository
public class AuditLogReader {

    private final DatabaseAccess database;

    public AuditLogReader(DatabaseAccess database) {
        this.database = database;
    }

    /** Eylem kataloğu ({@code audit_actions}), kimliğe göre sıralı. */
    public List<AuditActionInfo> actions() {
        return database.jdbc().sql("SELECT code, category, description_en FROM audit_actions ORDER BY id")
            .query((row, rowNumber) -> new AuditActionInfo(row.getString("code"), row.getString("category"),
                row.getString("description_en")))
            .list();
    }

    /** Kullanıcı adının (büyük/küçük harf duyarsız) hesap kimliği. */
    public Optional<UUID> accountId(String username) {
        return database.jdbc().sql("SELECT id FROM user_accounts WHERE lower(username) = lower(?)")
            .param(username).query(UUID.class).optional();
    }

    /** Aktörün işleminde ({@code @Transactional} çağırandan) çalışır; en yeni olay önce gelir. */
    public AuditLogPage search(AuditLogQuery query, AuthenticatedStaff actor) {
        database.bind(actor.accountId(), actor.sessionId());
        List<Row> rows = database.jdbc().sql("""
                SELECT id, occurred_at, actor_username, actor_role, action, action_category, result,
                       entity_type, entity_id, source, total_count
                FROM audit_search(?::uuid, ?::text, ?::timestamptz, ?::timestamptz, NULL, NULL, ?, ?)
                """)
            .params(query.actorAccountId(), query.action(), query.from(), query.to(), query.limit(), query.offset())
            .query(AuditLogReader::map)
            .list();
        long total = rows.isEmpty() ? 0 : rows.get(0).total();
        return new AuditLogPage(rows.stream().map(Row::entry).toList(), total, query.limit(), query.offset());
    }

    private static Row map(ResultSet row, int rowNumber) throws SQLException {
        Instant occurredAt = row.getObject("occurred_at", OffsetDateTime.class).toInstant();
        AuditLogEntry entry = new AuditLogEntry(row.getLong("id"), occurredAt, row.getString("actor_username"),
            row.getString("actor_role"), row.getString("action"), row.getString("action_category"),
            row.getString("result"), row.getString("entity_type"), row.getObject("entity_id", UUID.class),
            row.getString("source"));
        return new Row(entry, row.getLong("total_count"));
    }

    private record Row(AuditLogEntry entry, long total) {
    }

    /**
     * Doğrulanmış arama ölçütleri. {@code to} hariç tutulan üst sınırdır.
     *
     * @param actorAccountId {@code null} ise tüm kullanıcılar
     */
    public record AuditLogQuery(UUID actorAccountId, String action, OffsetDateTime from, OffsetDateTime to,
            int limit, int offset) {
    }

    /** OpenAPI {@code AuditAction}. */
    public record AuditActionInfo(String code, String category, String description) {
    }

    /**
     * OpenAPI {@code AuditEvent}. Olayın {@code details} alanı (önceki/sonraki değerler) listeye konmaz:
     * liste ekranı yalnızca kim, ne, hangi kayıt ve ne zaman sorularını yanıtlar.
     */
    public record AuditLogEntry(long id, Instant occurredAt, String actor, String actorRole, String action,
            String category, String result, String entityType, UUID entityId, String source) {
    }

    /** OpenAPI {@code AuditEventPage}. */
    public record AuditLogPage(List<AuditLogEntry> items, long total, int limit, int offset) {
    }
}
