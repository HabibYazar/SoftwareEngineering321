package org.hmscommunity.security.audit;

import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Optional;
import java.util.UUID;
import org.hmscommunity.common.HospitalTime;
import org.hmscommunity.common.web.FieldViolation;
import org.hmscommunity.common.web.RequestValidationException;
import org.hmscommunity.security.AuthenticatedStaff;
import org.hmscommunity.security.audit.AuditLogReader.AuditActionInfo;
import org.hmscommunity.security.audit.AuditLogReader.AuditLogPage;
import org.hmscommunity.security.audit.AuditLogReader.AuditLogQuery;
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

    private final AuditLogReader reader;
    private final HospitalTime hospitalTime;

    public AuditLogQueryService(AuditLogReader reader, HospitalTime hospitalTime) {
        this.reader = reader;
        this.hospitalTime = hospitalTime;
    }

    public List<AuditActionInfo> actions() {
        return reader.actions();
    }

    @Transactional
    public AuditLogPage search(String username, String action, LocalDate from, LocalDate to, Integer limit,
            Integer offset, AuthenticatedStaff actor) {
        List<FieldViolation> violations = new ArrayList<>();
        String user = username == null || username.isBlank() ? null : asciiUsername(username.strip());
        if (user != null && user.length() > MAX_USERNAME_LENGTH) {
            violations.add(new FieldViolation("username", "Size", "size must be between 1 and " + MAX_USERNAME_LENGTH));
        }
        String actionCode = action == null || action.isBlank() ? null : action.strip();
        if (actionCode != null && reader.actions().stream().noneMatch(known -> known.code().equals(actionCode))) {
            violations.add(new FieldViolation("action", "Unknown", "must be a known audit action code"));
        }
        if (from != null && to != null && to.isBefore(from)) {
            violations.add(new FieldViolation("to", "BeforeStart", "must not be before from"));
        }
        int pageSize = limit == null ? DEFAULT_LIMIT : limit;
        if (pageSize < 1 || pageSize > MAX_LIMIT) {
            violations.add(new FieldViolation("limit", "Range", "must be between 1 and " + MAX_LIMIT));
        }
        int skip = offset == null ? 0 : offset;
        if (skip < 0 || skip > MAX_OFFSET) {
            violations.add(new FieldViolation("offset", "Range", "must be between 0 and " + MAX_OFFSET));
        }
        if (!violations.isEmpty()) {
            throw new RequestValidationException(violations);
        }

        UUID actorAccountId = null;
        if (user != null) {
            Optional<UUID> account = reader.accountId(user);
            if (account.isEmpty()) {
                return new AuditLogPage(List.of(), 0, pageSize, skip);
            }
            actorAccountId = account.get();
        }
        return reader.search(new AuditLogQuery(actorAccountId, actionCode, startOf(from),
            to == null ? null : startOf(to.plusDays(1)), pageSize, skip), actor);
    }

    private OffsetDateTime startOf(LocalDate day) {
        return day == null ? null : day.atStartOfDay(hospitalTime.zone()).toOffsetDateTime();
    }

    /** Türkçe yerel ayarla büyütülmüş ASCII kullanıcı adını ("TEST.RECEPTİONİST") geri çevirir. */
    static String asciiUsername(String value) {
        return value.replace('İ', 'i').replace('ı', 'i').toLowerCase(Locale.ROOT);
    }
}
