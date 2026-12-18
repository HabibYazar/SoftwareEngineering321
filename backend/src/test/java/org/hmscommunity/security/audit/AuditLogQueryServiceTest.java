package org.hmscommunity.security.audit;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.hmscommunity.common.web.FieldViolation;
import org.hmscommunity.common.web.RequestValidationException;
import org.hmscommunity.security.AuthenticatedStaff;
import org.hmscommunity.security.StaffRole;
import org.hmscommunity.security.audit.AuditLogReader.AuditActionInfo;
import org.hmscommunity.security.audit.AuditLogReader.AuditLogPage;
import org.hmscommunity.security.audit.AuditLogReader.AuditLogQuery;
import org.junit.jupiter.api.Test;

/** US-04 (#154): denetim araması ölçütlerinin doğrulanması ve hastane gününe çevrilmesi. */
class AuditLogQueryServiceTest {

    private static final AuthenticatedStaff ADMIN =
        new AuthenticatedStaff(UUID.randomUUID(), "test.administrator", StaffRole.ADMINISTRATOR, UUID.randomUUID());
    private static final UUID RECEPTIONIST = UUID.randomUUID();

    /** Veritabanı yerine ölçütleri kaydeden okuyucu. */
    private static final class RecordingReader extends AuditLogReader {
        AuditLogQuery last;
        String lookedUp;

        RecordingReader() {
            super(null);
        }

        @Override
        public List<AuditActionInfo> actions() {
            return List.of(new AuditActionInfo("LOGIN_SUCCESS", "AUTH", "Sign-in"));
        }

        @Override
        public Optional<UUID> accountId(String username) {
            lookedUp = username;
            return "test.receptionist".equals(username) ? Optional.of(RECEPTIONIST) : Optional.empty();
        }

        @Override
        public AuditLogPage search(AuditLogQuery query, AuthenticatedStaff actor) {
            last = query;
            return new AuditLogPage(List.of(), 0, query.limit(), query.offset());
        }
    }

    private final RecordingReader reader = new RecordingReader();
    private final AuditLogQueryService service = new AuditLogQueryService(reader, () -> ZoneId.of("Europe/Istanbul"));

    @Test
    void datesAreWholeHospitalDaysBothInclusive() {
        service.search(null, null, LocalDate.of(2026, 12, 19), LocalDate.of(2026, 12, 19), null, null, ADMIN);

        // İstanbul gün başı UTC'de bir önceki günün 21:00'idir; üst sınır ertesi günün başıdır (hariç).
        assertThat(reader.last.from()).isEqualTo(OffsetDateTime.parse("2026-12-19T00:00+03:00"));
        assertThat(reader.last.to()).isEqualTo(OffsetDateTime.parse("2026-12-20T00:00+03:00"));
        assertThat(reader.last.from().toInstant().toString()).isEqualTo("2026-12-18T21:00:00Z");
    }

    @Test
    void turkishUpperCaseUsernameFindsTheAsciiAccount() {
        service.search("  TEST.RECEPTİONİST ", "LOGIN_SUCCESS", null, null, 50, 10, ADMIN);

        assertThat(reader.lookedUp).isEqualTo("test.receptionist");
        assertThat(reader.last.actorAccountId()).isEqualTo(RECEPTIONIST);
        assertThat(reader.last.action()).isEqualTo("LOGIN_SUCCESS");
        assertThat(reader.last.limit()).isEqualTo(50);
        assertThat(reader.last.offset()).isEqualTo(10);
        assertThat(AuditLogQueryService.asciiUsername("TEST.RECEPTıONIST")).isEqualTo("test.receptionist");
    }

    @Test
    void unknownUserIsAnEmptyPageWithoutASearch() {
        AuditLogPage page = service.search("nobody", null, null, null, null, null, ADMIN);

        assertThat(page.items()).isEmpty();
        assertThat(page.total()).isZero();
        assertThat(page.limit()).isEqualTo(AuditLogQueryService.DEFAULT_LIMIT);
        assertThat(reader.last).isNull();
    }

    @Test
    void invalidCriteriaAreReportedTogether() {
        assertThatThrownBy(() -> service.search("x".repeat(51), "NOT_AN_ACTION", LocalDate.of(2026, 12, 10),
                LocalDate.of(2026, 12, 1), 0, -1, ADMIN))
            .isInstanceOfSatisfying(RequestValidationException.class, ex -> assertThat(ex.violations())
                .extracting(FieldViolation::field).containsExactly("username", "action", "to", "limit", "offset"));
        assertThatThrownBy(() -> service.search(null, null, null, null, AuditLogQueryService.MAX_LIMIT + 1,
                AuditLogQueryService.MAX_OFFSET + 1, ADMIN))
            .isInstanceOf(RequestValidationException.class);
        assertThat(reader.last).isNull();
    }
}
