package org.hmscommunity.security.accounts;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.hmscommunity.common.persistence.DatabaseAccess;
import org.hmscommunity.common.persistence.PostgresErrors;
import org.hmscommunity.common.web.FieldViolation;
import org.hmscommunity.common.web.RequestValidationException;
import org.hmscommunity.security.AuthenticatedStaff;
import org.hmscommunity.security.StaffRole;
import org.springframework.dao.DataAccessException;
import org.springframework.stereotype.Repository;

/**
 * US-05: personel kayıtları ve hesapları ({@code staff_members}, {@code user_accounts}, {@code doctor_departments}).
 *
 * <p>Her yazma, aktör bağlamı ({@code hms_set_context}) bağlandıktan sonra yapılır. Veritabanı kuralları burada
 * tekrar edilmez, yalnızca çevrilir: izin ({@code STAFF_ACCOUNT_MANAGE}, {@code DEPARTMENT_MANAGE}), son aktif
 * yönetici ({@code HS001}), kendi hesabını kapatma ({@code HS002}), yalnızca hekimin departmana atanması
 * ({@code HS004}), rol/durum/parola değişiminde oturumların kapatılması ve denetim kayıtları tetikleyicilerdedir.
 */
@Repository
public class StaffAccountRepository {

    private static final String SELECT = """
            SELECT a.id, a.staff_member_id, a.username, a.status, s.first_name, s.last_name, s.title,
                   s.specialty, a.created_at, s.display_name, r.code AS role, d.department_id, s.version
            FROM user_accounts a
            JOIN staff_members s ON s.id = a.staff_member_id
            JOIN roles r ON r.id = s.role_id
            LEFT JOIN doctor_departments d ON d.staff_member_id = s.id
            """;

    private final DatabaseAccess database;

    public StaffAccountRepository(DatabaseAccess database) {
        this.database = database;
    }

    public List<StaffAccountView> list() {
        return database.jdbc().sql(SELECT + """
                ORDER BY s.last_name COLLATE "tr-TR-x-icu", s.first_name COLLATE "tr-TR-x-icu", a.username
                """)
            .query(StaffAccountRepository::map).list();
    }

    public Optional<StaffAccountView> find(UUID accountId) {
        return database.jdbc().sql(SELECT + "WHERE a.id = ?").param(accountId).query(StaffAccountRepository::map).optional();
    }

    public boolean usernameExists(String username) {
        return database.jdbc().sql("SELECT EXISTS (SELECT 1 FROM user_accounts WHERE lower(username) = lower(?))")
            .param(username).query(Boolean.class).single();
    }

    /** #331: kullanıcı adı başka bir hesapta var mı (büyük/küçük harf duyarsız; hesabın kendisi sayılmaz)? */
    public boolean usernameTaken(String username, UUID exceptAccountId) {
        return database.jdbc().sql("SELECT EXISTS (SELECT 1 FROM user_accounts WHERE lower(username) = lower(?) AND id <> ?)")
            .params(username, exceptAccountId).query(Boolean.class).single();
    }

    /**
     * #331: kullanıcı adını değiştirir. Veritabanı adı kırpar ve küçük harfe çevirir, yalnızca yöneticiye izin verir,
     * benzersizliği denetler ve değişikliği önceki/sonraki değerleriyle loglar; oturumlar kapatılmaz. Eşzamanlı iki
     * istekte aynı adı alan ikincisi alan hatası olarak döner.
     */
    public void updateUsername(UUID accountId, String username, AuthenticatedStaff actor) {
        database.bind(actor.accountId(), actor.sessionId());
        try {
            database.jdbc().sql("UPDATE user_accounts SET username = ?, version = version + 1 WHERE id = ?")
                .params(username, accountId).update();
        } catch (DataAccessException failure) {
            boolean duplicate = PostgresErrors.violates(failure, "uq_user_accounts_username")
                || PostgresErrors.serverError(failure).filter(message -> PostgresErrors.VALIDATION_FAILED.equals(message.getSQLState()))
                    .map(PostgresErrors::fieldErrors).orElse(List.of()).stream()
                    .anyMatch(error -> "username".equals(error.field()) && "DUPLICATE".equals(error.error()));
            if (duplicate) {
                throw new RequestValidationException(List.of(new FieldViolation("username", "Unique", "is already in use")));
            }
            throw failure;
        }
    }

    public boolean activeDepartmentExists(UUID departmentId) {
        return database.jdbc().sql("SELECT EXISTS (SELECT 1 FROM departments WHERE id = ? AND is_active)")
            .param(departmentId).query(Boolean.class).single();
    }

    /** Personel kaydını ve hesabını aynı işlemde oluşturur; yeni hesabın kimliğini döndürür. */
    public UUID create(NewStaffAccount account, String passwordHash, AuthenticatedStaff actor) {
        database.bind(actor.accountId(), actor.sessionId());
        UUID staffMemberId = database.jdbc().sql("""
                INSERT INTO staff_members (role_id, first_name, last_name, title, specialty)
                SELECT id, ?, ?, ?, ? FROM roles WHERE code = ?
                RETURNING id
                """)
            .params(account.firstName(), account.lastName(), account.title(), account.specialty(), account.role().apiName())
            .query(UUID.class).single();
        // Yönetici tarafından belirlenen parola geçicidir: hesap sahibi ilk fırsatta değiştirmelidir.
        return database.jdbc().sql("""
                INSERT INTO user_accounts (staff_member_id, username, password_hash, must_change_password)
                VALUES (?, ?, ?, true)
                RETURNING id
                """)
            .params(staffMemberId, account.username(), passwordHash)
            .query(UUID.class).single();
    }

    /** İyimser kilitle günceller; sürüm eşleşmezse {@code false}. */
    public boolean updateProfile(UUID staffMemberId, StaffAccountChanges changes, AuthenticatedStaff actor) {
        database.bind(actor.accountId(), actor.sessionId());
        return database.jdbc().sql("""
                UPDATE staff_members
                SET first_name = ?, last_name = ?, title = ?, specialty = ?, role_id = (SELECT id FROM roles WHERE code = ?),
                    version = version + 1
                WHERE id = ? AND version = ?
                """)
            .params(changes.firstName(), changes.lastName(), changes.title(), changes.specialty(), changes.role().apiName(), staffMemberId,
                changes.version())
            .update() == 1;
    }

    public void setStatus(UUID accountId, String status, AuthenticatedStaff actor) {
        database.bind(actor.accountId(), actor.sessionId());
        database.jdbc().sql("""
                UPDATE user_accounts SET status = ?, failed_login_count = 0, version = version + 1
                WHERE id = ? AND status <> ?
                """)
            .params(status, accountId, status).update();
    }

    public void setPassword(UUID accountId, String passwordHash, AuthenticatedStaff actor) {
        database.bind(actor.accountId(), actor.sessionId());
        database.jdbc().sql("""
                UPDATE user_accounts
                SET password_hash = ?, must_change_password = true, failed_login_count = 0, version = version + 1
                WHERE id = ?
                """)
            .params(passwordHash, accountId).update();
    }

    /** Hekimi tek departmana atar ({@code departmentId}) veya atamayı kaldırır ({@code null}). */
    public void assignDepartment(UUID staffMemberId, UUID departmentId, AuthenticatedStaff actor) {
        database.bind(actor.accountId(), actor.sessionId());
        if (departmentId == null) {
            database.jdbc().sql("DELETE FROM doctor_departments WHERE staff_member_id = ?").param(staffMemberId).update();
            return;
        }
        database.jdbc().sql("""
                INSERT INTO doctor_departments (staff_member_id, department_id) VALUES (?, ?)
                ON CONFLICT (staff_member_id) DO UPDATE SET department_id = EXCLUDED.department_id
                WHERE doctor_departments.department_id IS DISTINCT FROM EXCLUDED.department_id
                """)
            .params(staffMemberId, departmentId).update();
    }

    private static StaffAccountView map(ResultSet row, int rowNumber) throws SQLException {
        return new StaffAccountView(row.getObject("id", UUID.class), row.getObject("staff_member_id", UUID.class),
            row.getString("username"), row.getString("first_name"), row.getString("last_name"), row.getString("title"),
            row.getString("specialty"), row.getString("display_name"), StaffRole.fromApiName(row.getString("role")), row.getString("status"),
            row.getObject("department_id", UUID.class), row.getObject("created_at", OffsetDateTime.class).toInstant(),
            row.getLong("version"));
    }

    /**
     * OpenAPI {@code StaffAccount}. {@code id} hesabın, {@code staffMemberId} personel kaydının kimliğidir
     * (doktor dizini ve çalışma saatleri personel kimliğini kullanır). Parola özeti hiçbir zaman dönmez.
     */
    public record StaffAccountView(UUID id, UUID staffMemberId, String username, String firstName, String lastName,
            String title, String specialty, String displayName, StaffRole role, String status, UUID departmentId, Instant createdAt,
            long version) {
    }

    /** OpenAPI {@code NewStaffAccount}. {@code toString} parolayı içermez (CredentialLoggingTest kuralı). */
    public record NewStaffAccount(String username, String firstName, String lastName, String title, String specialty, StaffRole role,
            String password) {
        @Override
        public String toString() {
            return "NewStaffAccount[username=" + username + ", role=" + role + ", password=<redacted>]";
        }
    }

    /**
     * OpenAPI {@code StaffAccountChanges}. {@code username} isteğe bağlıdır (#331): verilirse yalnızca Yönetici
     * değiştirebilir; verilmezse kullanıcı adı değişmez. {@code specialty} verilmezse uzmanlık alanı değişmez, boş
     * metin alanı temizler.
     */
    public record StaffAccountChanges(String firstName, String lastName, String title, String specialty, StaffRole role, Long version,
            String username) {
    }
}
