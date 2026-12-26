package org.hmscommunity.security.audit;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Types;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import java.util.stream.Collectors;
import org.hmscommunity.common.persistence.DatabaseAccess;
import org.hmscommunity.security.AuthenticatedStaff;
import org.springframework.stereotype.Repository;

/**
 * US-04 (#152, #154): denetim kayıtlarını veritabanının {@code audit_event_search(...)} (V24) fonksiyonuyla okur.
 *
 * <p>Backend rolünün {@code audit_log} tablosunda hiçbir yetkisi yoktur. {@code audit_event_search} izni
 * ({@code AUDIT_LOG_VIEW}) aktör bağlamından kendisi denetler ve her okumayı {@code AUDIT_LOG_VIEWED} olayı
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

    /** Kayıt türleri ({@code audit_entity_types}), kimliğe göre sıralı. */
    public List<String> entityTypes() {
        return database.jdbc().sql("SELECT code FROM audit_entity_types ORDER BY id").query(String.class).list();
    }

    /** Aktörün işleminde ({@code @Transactional} çağırandan) çalışır; sıralama verilmezse en yeni olay önce gelir. */
    public AuditLogPage search(AuditLogQuery query, AuthenticatedStaff actor) {
        List<Row> rows = read("LIST", query, actor);
        long total = rows.isEmpty() ? 0 : rows.get(0).total();
        return new AuditLogPage(rows.stream().map(Row::entry).toList(), total, query.limit(), query.offset());
    }

    /** Tek olay, ayrıntısıyla. */
    public Optional<AuditLogRecord> find(long eventId, AuthenticatedStaff actor) {
        return read("DETAIL", AuditLogQuery.ofIds(List.of(eventId), 1), actor).stream().findFirst().map(Row::toRecord);
    }

    /** Dışa aktarma; veritabanı {@code AUDIT_LOG_EXPORTED} olayı yazar. */
    public AuditLogExport export(AuditLogQuery query, AuthenticatedStaff actor) {
        List<Row> rows = read("EXPORT", query, actor);
        return new AuditLogExport(rows.stream().map(Row::toRecord).toList(), rows.isEmpty() ? 0 : rows.get(0).total());
    }

    /**
     * [from, to) aralığındaki olayların saat ve sonuca göre sayıları (V32). Kaç olay olursa olsun tek okumadır ve
     * veritabanı bir {@code AUDIT_LOG_VIEWED} olayı yazar.
     */
    public List<ActivityCount> activity(Instant from, Instant to, AuthenticatedStaff actor) {
        database.bind(actor.accountId(), actor.sessionId());
        return database.jdbc().sql("SELECT hour, result, total FROM audit_activity_counts(?, ?)")
            .params(from.atOffset(ZoneOffset.UTC), to.atOffset(ZoneOffset.UTC))
            .query((row, rowNumber) -> new ActivityCount(row.getObject("hour", OffsetDateTime.class).toInstant(),
                row.getString("result"), row.getLong("total")))
            .list();
    }

    private List<Row> read(String purpose, AuditLogQuery query, AuthenticatedStaff actor) {
        database.bind(actor.accountId(), actor.sessionId());
        return database.jdbc().sql("""
                SELECT id, occurred_at, actor_username, actor_role, action, action_description, action_category, result,
                       entity_type, entity_id, details, source, total_count
                FROM audit_event_search(:purpose, CAST(:ids AS bigint[]), CAST(:account AS uuid), :role, :action, :category,
                                        :entityType, :result, CAST(:from AS timestamptz), CAST(:to AS timestamptz), :keyword,
                                        :sort, :descending, :limit, :offset)
                """)
            .param("purpose", purpose).param("ids", query.ids() == null ? null : arrayLiteral(query.ids()))
            .param("account", query.actorAccountId()).param("role", query.role(), Types.VARCHAR)
            .param("action", query.action(), Types.VARCHAR).param("category", query.category(), Types.VARCHAR)
            .param("entityType", query.entityType(), Types.VARCHAR).param("result", query.result(), Types.VARCHAR)
            .param("from", query.from()).param("to", query.to()).param("keyword", query.keyword(), Types.VARCHAR)
            .param("sort", query.sort()).param("descending", query.descending()).param("limit", query.limit())
            .param("offset", query.offset())
            .query(AuditLogReader::map)
            .list();
    }

    private static String arrayLiteral(List<Long> ids) {
        return ids.stream().map(String::valueOf).collect(Collectors.joining(",", "{", "}"));
    }

    private static Row map(ResultSet row, int rowNumber) throws SQLException {
        Instant occurredAt = row.getObject("occurred_at", OffsetDateTime.class).toInstant();
        AuditLogEntry entry = new AuditLogEntry(row.getLong("id"), occurredAt, row.getString("actor_username"),
            row.getString("actor_role"), row.getString("action"), row.getString("action_description"),
            row.getString("action_category"), row.getString("result"), row.getString("entity_type"),
            row.getObject("entity_id", UUID.class), row.getString("source"));
        return new Row(entry, row.getString("details"), row.getLong("total_count"));
    }

    private record Row(AuditLogEntry entry, String details, long total) {
        AuditLogRecord toRecord() {
            return new AuditLogRecord(entry, details);
        }
    }

    /**
     * Doğrulanmış arama ölçütleri; {@code null} ölçüt uygulanmaz. {@code to} hariç tutulan üst sınırdır.
     *
     * @param ids yalnızca bu olaylar (seçilenleri dışa aktarma, ayrıntı)
     * @param category OpenAPI {@code module}
     */
    public record AuditLogQuery(List<Long> ids, UUID actorAccountId, String role, String action, String category, String entityType,
            String result, String keyword, OffsetDateTime from, OffsetDateTime to, String sort, boolean descending, int limit, int offset) {

        static AuditLogQuery ofIds(List<Long> ids, int limit) {
            return new AuditLogQuery(ids, null, null, null, null, null, null, null, null, null, "occurredAt", true, limit, 0);
        }
    }

    /** @param details olayın ham JSON ayrıntısı; gösterilmeden önce {@link AuditDetailMasker} uygulanır */
    public record AuditLogRecord(AuditLogEntry entry, String details) {
    }

    /** @param total ölçütlere uyan tüm olayların sayısı ({@code records} sınırlı olabilir) */
    public record AuditLogExport(List<AuditLogRecord> records, long total) {
    }

    /** OpenAPI {@code AuditAction}. */
    public record AuditActionInfo(String code, String category, String description) {
    }

    /**
     * OpenAPI {@code AuditEvent}. Olayın {@code details} alanı (önceki/sonraki değerler) listeye konmaz:
     * liste ekranı yalnızca kim, ne, hangi kayıt ve ne zaman sorularını yanıtlar.
     */
    public record AuditLogEntry(long id, Instant occurredAt, String actor, String actorRole, String action, String description,
            String category, String result, String entityType, UUID entityId, String source) {
    }

    /** OpenAPI {@code AuditActivityCount}: {@code hour} ile başlayan saatte bu sonuçla biten olay sayısı. */
    public record ActivityCount(Instant hour, String result, long count) {
    }

    /** OpenAPI {@code AuditEventPage}. */
    public record AuditLogPage(List<AuditLogEntry> items, long total, int limit, int offset) {
    }
}
