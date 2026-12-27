package org.hmscommunity.security.audit;

import com.fasterxml.jackson.annotation.JsonUnwrapped;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Locale;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.function.Supplier;
import org.hmscommunity.common.HospitalTime;
import org.hmscommunity.common.web.ApiException;
import org.hmscommunity.common.web.FieldViolation;
import org.hmscommunity.common.web.RequestValidationException;
import org.hmscommunity.security.AuthenticatedStaff;
import org.hmscommunity.security.StaffRole;
import org.hmscommunity.security.audit.AuditLogReader.ActivityCount;
import org.hmscommunity.security.audit.AuditLogReader.AuditActionInfo;
import org.hmscommunity.security.audit.AuditLogReader.AuditLogEntry;
import org.hmscommunity.security.audit.AuditLogReader.AuditLogExport;
import org.hmscommunity.security.audit.AuditLogReader.AuditLogPage;
import org.hmscommunity.security.audit.AuditLogReader.AuditLogQuery;
import org.hmscommunity.security.audit.AuditLogReader.AuditLogRecord;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * US-04 (#154): yöneticinin denetim kayıtlarını kullanıcıya, eylem türüne ve tarih aralığına göre araması.
 *
 * <p>Tarihler hastane saat dilimindeki (Europe/Istanbul) günlerdir: {@code from} o günün başından, {@code to} o günün
 * sonuna kadar (dahil) arar. Yönetici ekranındaki tarih seçicisi yerel günü gönderir; UTC günü kullanılsaydı
 * 00:00-03:00 arasındaki olaylar yanlış güne düşerdi. Bilinmeyen bir kullanıcı adı hata değil, boş sonuçtur.
 * Kullanıcı adları yalnızca ASCII küçük harftir; Türkçe klavyeyle yazılan "İ/ı" harfleri "i" sayılır.
 */
@Service
public class AuditLogQueryService {

    static final int DEFAULT_LIMIT = 100;
    /** {@code audit_search} sınırı 1..1000; arayüzün tek seferde gösterdiği en fazla satır daha küçüktür. */
    static final int MAX_LIMIT = 500;
    static final int MAX_OFFSET = 100_000;
    static final int MAX_USERNAME_LENGTH = 50;
    static final int MAX_KEYWORD_LENGTH = 100;
    /** Tek dosyaya aktarılabilen en fazla olay. */
    static final int MAX_EXPORT = 20_000;
    static final int MAX_SELECTED = 200;
    static final Duration ACTIVITY_PERIOD = Duration.ofHours(24);
    private static final Set<String> SORTABLE = Set.of("occurredAt", "actor", "actorRole", "action", "category", "entityType", "result");
    private static final ObjectMapper JSON = new ObjectMapper();

    private final AuditLogReader reader;
    private final HospitalTime hospitalTime;

    public AuditLogQueryService(AuditLogReader reader, HospitalTime hospitalTime) {
        this.reader = reader;
        this.hospitalTime = hospitalTime;
    }

    public List<AuditActionInfo> actions() {
        return reader.actions();
    }

    public List<String> entityTypes() {
        return reader.entityTypes();
    }

    @Transactional
    public AuditLogPage search(String username, String action, LocalDate from, LocalDate to, Integer limit,
            Integer offset, AuthenticatedStaff actor) {
        return search(new AuditFilters(username, null, action, null, null, null, null, from, to, null), limit, offset, actor);
    }

    @Transactional
    public AuditLogPage search(AuditFilters filters, Integer limit, Integer offset, AuthenticatedStaff actor) {
        List<FieldViolation> violations = new ArrayList<>();
        Criteria criteria = criteria(filters, violations);
        int pageSize = limit == null ? DEFAULT_LIMIT : limit;
        if (pageSize < 1 || pageSize > MAX_LIMIT) {
            violations.add(new FieldViolation("limit", "Range", "must be between 1 and " + MAX_LIMIT));
        }
        int skip = offset == null ? 0 : offset;
        if (skip < 0 || skip > MAX_OFFSET) {
            violations.add(new FieldViolation("offset", "Range", "must be between 0 and " + MAX_OFFSET));
        }
        throwIfAny(violations);
        Optional<AuditLogQuery> query = query(criteria, null, pageSize, skip);
        return query.isEmpty() ? new AuditLogPage(List.of(), 0, pageSize, skip) : reader.search(query.get(), actor);
    }

    /** {@code to} anından önceki 24 saatin saatlik olay sayıları; kişi veya kayıt bilgisi içermez (#152). */
    @Transactional
    public AuditActivity activity(Instant to, AuthenticatedStaff actor) {
        Instant from = to.minus(ACTIVITY_PERIOD);
        return new AuditActivity(from, to, reader.activity(from, to, actor));
    }

    /** Tek olayın gizlilik kuralları uygulanmış ayrıntısı; okuma da loglanır. */
    @Transactional
    public AuditEventDetails find(long eventId, AuthenticatedStaff actor) {
        return reader.find(eventId, actor).map(this::describe).orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND,
            "AUDIT_EVENT_NOT_FOUND", "Audit event not found", "No audit event exists with this id."));
    }

    /**
     * Seçilen olaylar ({@code ids}) veya ölçütlere uyan olayların tamamı. Sınırı aşan istek sessizce kesilmez, 400
     * ile reddedilir.
     */
    @Transactional
    public List<AuditEventDetails> export(AuditFilters filters, List<Long> ids, AuthenticatedStaff actor) {
        List<FieldViolation> violations = new ArrayList<>();
        Criteria criteria = criteria(filters, violations);
        List<Long> selected = ids == null || ids.isEmpty() ? null : ids.stream().distinct().toList();
        if (selected != null && selected.size() > MAX_SELECTED) {
            violations.add(new FieldViolation("ids", "Size", "must contain at most " + MAX_SELECTED + " events"));
        }
        throwIfAny(violations);
        Optional<AuditLogQuery> query = query(criteria, selected, MAX_EXPORT, 0);
        if (query.isEmpty()) {
            return List.of();
        }
        AuditLogExport export = reader.export(query.get(), actor);
        if (export.total() > MAX_EXPORT) {
            throw new RequestValidationException(List.of(new FieldViolation("export", "TooLarge",
                "matches " + export.total() + " events; narrow the filters to at most " + MAX_EXPORT)));
        }
        return export.records().stream().map(this::describe).toList();
    }

    public ZoneId zone() {
        return hospitalTime.zone();
    }

    private AuditEventDetails describe(AuditLogRecord row) {
        try {
            JsonNode details = row.details() == null ? null : JSON.readTree(row.details());
            return new AuditEventDetails(row.entry(), AuditDetailMasker.describe(row.entry().entityType(), details));
        } catch (JsonProcessingException ex) {
            throw new IllegalStateException("Stored audit details are not valid JSON", ex);
        }
    }

    private record Criteria(String username, String role, String action, String module, String entityType, String result,
            String keyword, OffsetDateTime from, OffsetDateTime to, String sort, boolean descending) {
    }

    private Criteria criteria(AuditFilters filters, List<FieldViolation> violations) {
        String user = blankToNull(filters.username());
        user = user == null ? null : asciiUsername(user);
        if (user != null && user.length() > MAX_USERNAME_LENGTH) {
            violations.add(new FieldViolation("username", "Size", "size must be between 1 and " + MAX_USERNAME_LENGTH));
        }
        String role = known("role", filters.role(), () -> Arrays.stream(StaffRole.values()).map(StaffRole::apiName).toList(), violations);
        String action = known("action", filters.action(), () -> reader.actions().stream().map(AuditActionInfo::code).toList(), violations);
        String module = known("module", filters.module(), () -> reader.actions().stream().map(AuditActionInfo::category).toList(), violations);
        String entityType = known("entityType", filters.entityType(), reader::entityTypes, violations);
        String result = known("result", filters.result(), () -> List.of("SUCCESS", "FAILURE", "DENIED"), violations);
        String keyword = blankToNull(filters.query());
        if (keyword != null && keyword.length() > MAX_KEYWORD_LENGTH) {
            violations.add(new FieldViolation("query", "Size", "size must be between 1 and " + MAX_KEYWORD_LENGTH));
        }
        if (filters.from() != null && filters.to() != null && filters.to().isBefore(filters.from())) {
            violations.add(new FieldViolation("to", "BeforeStart", "must not be before from"));
        }
        String[] sort = (filters.sort() == null || filters.sort().isBlank() ? "occurredAt,desc" : filters.sort().strip()).split(",", 2);
        boolean descending = sort.length < 2 || "desc".equals(sort[1]);
        if (!SORTABLE.contains(sort[0]) || (sort.length == 2 && !"asc".equals(sort[1]) && !"desc".equals(sort[1]))) {
            violations.add(new FieldViolation("sort", "Unknown", "must be a sortable column followed by ,asc or ,desc"));
        }
        return new Criteria(user, role, action, module, entityType, result, keyword, startOf(filters.from()),
            filters.to() == null ? null : startOf(filters.to().plusDays(1)), sort[0], descending);
    }

    /** Kullanıcı adı hiçbir hesapla eşleşmiyorsa boş: arama yapılmaz. */
    private Optional<AuditLogQuery> query(Criteria criteria, List<Long> ids, int limit, int offset) {
        UUID actorAccountId = null;
        if (criteria.username() != null) {
            Optional<UUID> account = reader.accountId(criteria.username());
            if (account.isEmpty()) {
                return Optional.empty();
            }
            actorAccountId = account.get();
        }
        return Optional.of(new AuditLogQuery(ids, actorAccountId, criteria.role(), criteria.action(), criteria.module(),
            criteria.entityType(), criteria.result(), criteria.keyword(), criteria.from(), criteria.to(), criteria.sort(),
            criteria.descending(), limit, offset));
    }

    private static String known(String field, String value, Supplier<List<String>> values, List<FieldViolation> violations) {
        String code = blankToNull(value);
        if (code != null && !values.get().contains(code)) {
            violations.add(new FieldViolation(field, "Unknown", "must be a known " + field + " code"));
        }
        return code;
    }

    private static String blankToNull(String value) {
        return value == null || value.isBlank() ? null : value.strip();
    }

    private static void throwIfAny(List<FieldViolation> violations) {
        if (!violations.isEmpty()) {
            throw new RequestValidationException(violations);
        }
    }

    private OffsetDateTime startOf(LocalDate day) {
        return day == null ? null : day.atStartOfDay(hospitalTime.zone()).toOffsetDateTime();
    }

    /** Türkçe yerel ayarla büyütülmüş ASCII kullanıcı adını ("TEST.RECEPTİONİST") geri çevirir. */
    static String asciiUsername(String value) {
        return value.replace('İ', 'i').replace('ı', 'i').toLowerCase(Locale.ROOT);
    }

    /** Doğrulanmamış arama ölçütleri; {@code sort} biçimi {@code sütun,asc|desc}. */
    public record AuditFilters(String username, String role, String action, String module, String entityType, String result,
            String query, LocalDate from, LocalDate to, String sort) {
    }

    /** OpenAPI {@code AuditActivity}: [{@code from}, {@code to}) aralığı; olay olmayan saatler listelenmez. */
    public record AuditActivity(Instant from, Instant to, List<ActivityCount> counts) {
    }

    /** OpenAPI {@code AuditEventDetails}. */
    public record AuditEventDetails(@JsonUnwrapped AuditLogEntry event, @JsonUnwrapped AuditDetailMasker.Details details) {
    }
}
