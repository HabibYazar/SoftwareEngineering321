package org.hmscommunity.security.accounts;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.Instant;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import org.hmscommunity.common.web.FieldViolation;
import org.hmscommunity.common.web.RequestValidationException;
import org.hmscommunity.security.AuthenticatedStaff;
import org.hmscommunity.security.StaffRole;
import org.hmscommunity.security.accounts.StaffAccountRepository.StaffAccountChanges;
import org.hmscommunity.security.accounts.StaffAccountRepository.StaffAccountView;
import org.junit.jupiter.api.Test;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.crypto.password.NoOpPasswordEncoder;

/** #331 (DR-01.2): yöneticinin personel kullanıcı adını değiştirmesi; veritabanı kuralları PostgreSQL testlerindedir. */
class StaffAccountServiceTest {

    private static final AuthenticatedStaff ADMIN =
        new AuthenticatedStaff(UUID.randomUUID(), "test.administrator", StaffRole.ADMINISTRATOR, UUID.randomUUID());
    private static final AuthenticatedStaff MANAGER =
        new AuthenticatedStaff(UUID.randomUUID(), "test.receptionist", StaffRole.RECEPTIONIST, UUID.randomUUID());

    /** Bellekte hesap tutan dublör; kullanıcı adı benzersizliği büyük/küçük harf duyarsızdır. */
    private static final class Accounts extends StaffAccountRepository {
        final Map<UUID, StaffAccountView> rows = new HashMap<>();
        final List<String> renames = new ArrayList<>();

        Accounts() {
            super(null);
        }

        UUID add(String username, StaffRole role) {
            UUID id = UUID.randomUUID();
            rows.put(id, new StaffAccountView(id, UUID.randomUUID(), username, "Sentetik", "Personel", null, "Kardiyoloji",
                "Sentetik Personel", role, "ACTIVE", null, Instant.EPOCH, 0));
            return id;
        }

        @Override
        public Optional<StaffAccountView> find(UUID accountId) {
            return Optional.ofNullable(rows.get(accountId));
        }

        @Override
        public boolean usernameTaken(String username, UUID exceptAccountId) {
            return rows.values().stream().anyMatch(a -> !a.id().equals(exceptAccountId) && a.username().equalsIgnoreCase(username));
        }

        @Override
        public boolean updateProfile(UUID staffMemberId, StaffAccountChanges changes, AuthenticatedStaff actor) {
            StaffAccountView current = rows.values().stream().filter(a -> a.staffMemberId().equals(staffMemberId)).findFirst().orElseThrow();
            if (current.version() != changes.version()) {
                return false;
            }
            rows.put(current.id(), new StaffAccountView(current.id(), staffMemberId, current.username(), changes.firstName(),
                changes.lastName(), changes.title(), changes.specialty(), current.displayName(), changes.role(), current.status(), null,
                current.createdAt(), current.version() + 1));
            return true;
        }

        @Override
        public void updateUsername(UUID accountId, String username, AuthenticatedStaff actor) {
            StaffAccountView c = rows.get(accountId);
            renames.add(username);
            rows.put(accountId, new StaffAccountView(c.id(), c.staffMemberId(), username, c.firstName(), c.lastName(), c.title(),
                c.specialty(), c.displayName(), c.role(), c.status(), c.departmentId(), c.createdAt(), c.version()));
        }
    }

    private final Accounts accounts = new Accounts();
    private final StaffAccountService service = new StaffAccountService(accounts, NoOpPasswordEncoder.getInstance());

    private static StaffAccountChanges changes(StaffRole role, long version, String username) {
        return new StaffAccountChanges("Sentetik", "Personel", null, null, role, version, username);
    }

    private List<String> violations(UUID id, String username) {
        RequestValidationException[] captured = new RequestValidationException[1];
        assertThatThrownBy(() -> service.update(id, changes(StaffRole.NURSE, 0, username), ADMIN))
            .isInstanceOfSatisfying(RequestValidationException.class, ex -> captured[0] = ex);
        return captured[0].violations().stream().map((FieldViolation v) -> v.field() + " " + v.code()).toList();
    }

    @Test
    void administratorChangesAUsernameWhichIsTrimmedAndLowerCased() {
        UUID id = accounts.add("it.old", StaffRole.NURSE);

        StaffAccountView renamed = service.update(id, changes(StaffRole.NURSE, 0, "  IT.New_01 "), ADMIN);

        assertThat(renamed.username()).isEqualTo("it.new_01");
        assertThat(accounts.renames).containsExactly("it.new_01");
        assertThat(service.update(id, changes(StaffRole.NURSE, 1, "İT.YENİ"), ADMIN).username())
            .as("Turkish keyboard upper case").isEqualTo("it.yeni");
        assertThat(StaffAccountService.asciiUsername(" test.receptıonist ")).isEqualTo("test.receptionist");
    }

    @Test
    void usernameStaysWhenOmittedOrUnchangedInAnotherCase() {
        UUID id = accounts.add("it.same", StaffRole.NURSE);

        service.update(id, changes(StaffRole.NURSE, 0, null), ADMIN);
        service.update(id, changes(StaffRole.NURSE, 1, "IT.SAME"), ADMIN);

        assertThat(accounts.renames).isEmpty();
        assertThat(accounts.rows.get(id).username()).isEqualTo("it.same");
    }

    @Test
    void invalidBlankAndTakenUsernamesAreRejected() {
        UUID id = accounts.add("it.one", StaffRole.NURSE);
        accounts.add("it.two", StaffRole.LAB_TECHNICIAN);

        assertThat(violations(id, "Bad Name!")).containsExactly("username Pattern");
        assertThat(violations(id, "ab")).containsExactly("username Pattern");
        assertThat(violations(id, "x".repeat(51))).containsExactly("username Pattern");
        assertThat(violations(id, "   ")).containsExactly("username NotBlank");
        assertThat(violations(id, "IT.TWO")).containsExactly("username Unique");
        assertThat(accounts.renames).isEmpty();
        assertThat(accounts.rows.get(id).version()).as("nothing was written").isZero();
    }

    @Test
    void onlyAnAdministratorMayChangeAUsername() {
        UUID id = accounts.add("it.nurse", StaffRole.NURSE);

        assertThatThrownBy(() -> service.update(id, changes(StaffRole.NURSE, 0, "it.renamed"), MANAGER))
            .isInstanceOf(AccessDeniedException.class);
        assertThat(service.update(id, changes(StaffRole.NURSE, 0, "it.nurse"), MANAGER).version())
            .as("other fields without a username change are allowed").isEqualTo(1);
        assertThat(accounts.renames).isEmpty();
    }

    @Test
    void administratorRenamesOwnAccountButKeepsTheRole() {
        UUID self = accounts.add("test.administrator", StaffRole.ADMINISTRATOR);
        AuthenticatedStaff me = new AuthenticatedStaff(self, "test.administrator", StaffRole.ADMINISTRATOR, UUID.randomUUID());

        assertThat(service.update(self, changes(StaffRole.ADMINISTRATOR, 0, "test.yonetici"), me).username())
            .isEqualTo("test.yonetici");
        assertThatThrownBy(() -> service.update(self, changes(StaffRole.NURSE, 1, null), me))
            .isInstanceOfSatisfying(org.hmscommunity.common.web.ApiException.class,
                ex -> assertThat(ex.code()).isEqualTo("SELF_ROLE_CHANGE"));
    }

    @Test
    void specialtyIsKeptWhenOmittedAndClearedWhenBlank() {
        UUID id = accounts.add("test.physician", StaffRole.PHYSICIAN);
        AuthenticatedStaff admin = new AuthenticatedStaff(UUID.randomUUID(), "admin", StaffRole.ADMINISTRATOR, UUID.randomUUID());

        assertThat(service.update(id, changes(StaffRole.PHYSICIAN, 0, null), admin).specialty()).isEqualTo("Kardiyoloji");
        assertThat(service.update(id, new StaffAccountChanges("Sentetik", "Personel", null, "  Nöroloji ", StaffRole.PHYSICIAN, 1L, null), admin)
            .specialty()).isEqualTo("Nöroloji");
        assertThat(service.update(id, new StaffAccountChanges("Sentetik", "Personel", null, " ", StaffRole.PHYSICIAN, 2L, null), admin)
            .specialty()).isNull();
    }
}
