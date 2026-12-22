package org.hmscommunity.security.accounts;

import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.UUID;
import java.util.regex.Pattern;
import org.hmscommunity.common.web.ApiException;
import org.hmscommunity.common.web.ConcurrentUpdateException;
import org.hmscommunity.common.web.FieldViolation;
import org.hmscommunity.common.web.RequestValidationException;
import org.hmscommunity.security.AuthenticatedStaff;

import org.hmscommunity.security.accounts.StaffAccountRepository.NewStaffAccount;
import org.hmscommunity.security.accounts.StaffAccountRepository.StaffAccountChanges;
import org.hmscommunity.security.accounts.StaffAccountRepository.StaffAccountView;
import org.hmscommunity.security.StaffRole;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * US-05 (#170): yöneticinin personel hesaplarını yönetmesi.
 *
 * <p>Alan kuralları veritabanının {@code field_rules} kataloğuyla aynıdır (kullanıcı adı {@code ^[a-z0-9._-]{3,50}$},
 * ad/soyad 1–100, ünvan en çok 50 karakter); parola kuralı ilk yöneticininkiyle aynıdır (12 karakter – 72 bayt).
 * Parola yalnızca BCrypt özeti olarak saklanır, hiçbir yanıtta veya logda yer almaz.
 */
@Service
@Transactional
public class StaffAccountService {

    static final Pattern USERNAME = Pattern.compile("^[a-z0-9._-]{3,50}$");
    static final int MAX_NAME_LENGTH = 100;
    static final int MAX_TITLE_LENGTH = 50;
    static final int MAX_SPECIALTY_LENGTH = 100;
    static final int MIN_PASSWORD_LENGTH = 12;
    /** BCrypt yalnızca ilk 72 baytı kullanır; daha uzun parolalar sessizce kısalmasın diye reddedilir. */
    static final int MAX_PASSWORD_BYTES = 72;

    static final String ACTIVE = "ACTIVE";
    static final String DEACTIVATED = "DEACTIVATED";

    private final StaffAccountRepository accounts;
    private final PasswordEncoder passwordEncoder;

    public StaffAccountService(StaffAccountRepository accounts, PasswordEncoder passwordEncoder) {
        this.accounts = accounts;
        this.passwordEncoder = passwordEncoder;
    }

    @Transactional(readOnly = true)
    public List<StaffAccountView> list() {
        return accounts.list();
    }

    public StaffAccountView create(NewStaffAccount input, AuthenticatedStaff actor) {
        List<FieldViolation> violations = new ArrayList<>();
        String username = input.username() == null ? null : asciiUsername(input.username());
        if (username == null || username.isEmpty()) {
            violations.add(new FieldViolation("username", "NotBlank", "must not be blank"));
        } else if (!USERNAME.matcher(username).matches()) {
            violations.add(new FieldViolation("username", "Pattern",
                "must be 3-50 characters of lowercase letters, digits, dots, underscores or dashes"));
        }
        String firstName = required("firstName", input.firstName(), MAX_NAME_LENGTH, violations);
        String lastName = required("lastName", input.lastName(), MAX_NAME_LENGTH, violations);
        String title = optional("title", input.title(), MAX_TITLE_LENGTH, violations);
        String specialty = optional("specialty", input.specialty(), MAX_SPECIALTY_LENGTH, violations);
        if (input.role() == null) {
            violations.add(new FieldViolation("role", "NotNull", "must not be null"));
        }
        validatePassword(input.password(), violations);
        if (violations.isEmpty() && accounts.usernameExists(username)) {
            violations.add(new FieldViolation("username", "Unique", "is already in use"));
        }
        if (!violations.isEmpty()) {
            throw new RequestValidationException(violations);
        }
        NewStaffAccount account = new NewStaffAccount(username, firstName, lastName, title, specialty, input.role(), null);
        UUID accountId = accounts.create(account, passwordEncoder.encode(input.password()), actor);
        return accounts.find(accountId).orElseThrow(StaffAccountNotFoundException::new);
    }

    /**
     * Ad, soyad, ünvan, rol ve isteğe bağlı olarak kullanıcı adı değişir. Rol değişince hesabın oturumları veritabanında
     * kapatılır.
     *
     * <p>#331 (DR-01.2): kullanıcı adını yalnızca Yönetici değiştirir; hesap oluşturmadaki kurallar geçerlidir (kırpılır,
     * küçük harfe çevrilir, {@code ^[a-z0-9._-]{3,50}$}, büyük/küçük harf duyarsız benzersiz). Hesabın kendi adı dolu
     * sayılmaz. Açık oturumlar geçerli kalır; sonraki girişte yalnızca yeni ad çalışır. {@code username} verilmezse
     * kullanıcı adı değişmez.
     */
    public StaffAccountView update(UUID accountId, StaffAccountChanges input, AuthenticatedStaff actor) {
        List<FieldViolation> violations = new ArrayList<>();
        String username = input.username() == null ? null : normalizedUsername(input.username(), violations);
        String firstName = required("firstName", input.firstName(), MAX_NAME_LENGTH, violations);
        String lastName = required("lastName", input.lastName(), MAX_NAME_LENGTH, violations);
        String title = optional("title", input.title(), MAX_TITLE_LENGTH, violations);
        String specialty = optional("specialty", input.specialty(), MAX_SPECIALTY_LENGTH, violations);
        if (input.role() == null) {
            violations.add(new FieldViolation("role", "NotNull", "must not be null"));
        }
        if (input.version() == null) {
            violations.add(new FieldViolation("version", "NotNull", "must not be null"));
        }
        if (!violations.isEmpty()) {
            throw new RequestValidationException(violations);
        }
        StaffAccountView current = accounts.find(accountId).orElseThrow(StaffAccountNotFoundException::new);
        if (current.id().equals(actor.accountId()) && current.role() != input.role()) {
            throw new ApiException(HttpStatus.CONFLICT, "SELF_ROLE_CHANGE", "Own role cannot be changed",
                "Administrators cannot change their own role. Ask another administrator.");
        }
        boolean renamed = username != null && !username.equals(current.username());
        if (renamed && actor.role() != StaffRole.ADMINISTRATOR) {
            // Veritabanı da yalnızca yöneticiye izin verir (V1 field_rules: username yönetici dışında değiştirilemez).
            throw new AccessDeniedException("Only an administrator may change a username");
        }
        if (renamed && accounts.usernameTaken(username, accountId)) {
            throw new RequestValidationException(List.of(new FieldViolation("username", "Unique", "is already in use")));
        }
        StaffAccountChanges changes = new StaffAccountChanges(firstName, lastName, title,
            input.specialty() == null ? current.specialty() : specialty, input.role(), input.version(), null);
        if (!accounts.updateProfile(current.staffMemberId(), changes, actor)) {
            throw new ConcurrentUpdateException();
        }
        if (renamed) {
            accounts.updateUsername(accountId, username, actor);
        }
        return accounts.find(accountId).orElseThrow(StaffAccountNotFoundException::new);
    }

    /**
     * Kullanıcı adı yalnızca ASCII küçük harftir: kırpılır, küçük harfe çevrilir ve Türkçe klavyeyle yazılan "İ/ı"
     * harfleri "i" sayılır (aksi halde "IT.YENİ" kuralı geçemezdi). Oluşturma ve değiştirme aynı kuralı kullanır.
     */
    static String asciiUsername(String value) {
        return value.strip().replace('İ', 'i').replace('ı', 'i').toLowerCase(Locale.ROOT);
    }

    /** Hesap oluşturmadaki kullanıcı adı kuralı; hata varsa listeye eklenir. */
    private static String normalizedUsername(String value, List<FieldViolation> violations) {
        String username = asciiUsername(value);
        if (username.isEmpty()) {
            violations.add(new FieldViolation("username", "NotBlank", "must not be blank"));
        } else if (!USERNAME.matcher(username).matches()) {
            violations.add(new FieldViolation("username", "Pattern",
                "must be 3-50 characters of lowercase letters, digits, dots, underscores or dashes"));
        }
        return username;
    }

    /** Devre dışı bırakma hesabın açık oturumlarını kapatır; yönetici kendini ve son yöneticiyi kapatamaz. */
    public StaffAccountView setActive(UUID accountId, boolean active, AuthenticatedStaff actor) {
        accounts.find(accountId).orElseThrow(StaffAccountNotFoundException::new);
        accounts.setStatus(accountId, active ? ACTIVE : DEACTIVATED, actor);
        return accounts.find(accountId).orElseThrow(StaffAccountNotFoundException::new);
    }

    /** Yönetici geçici bir parola belirler; hesabın diğer oturumları kapatılır. */
    public void resetPassword(UUID accountId, String password, AuthenticatedStaff actor) {
        List<FieldViolation> violations = new ArrayList<>();
        validatePassword(password, violations);
        if (!violations.isEmpty()) {
            throw new RequestValidationException(violations);
        }
        accounts.find(accountId).orElseThrow(StaffAccountNotFoundException::new);
        accounts.setPassword(accountId, passwordEncoder.encode(password), actor);
    }

    /** Hekim kategorisindeki (Physician, Doctor) personeli bir departmana atar veya atamayı kaldırır. */
    public StaffAccountView assignDepartment(UUID accountId, UUID departmentId, AuthenticatedStaff actor) {
        StaffAccountView current = accounts.find(accountId).orElseThrow(StaffAccountNotFoundException::new);
        if (departmentId != null && !current.role().isPhysician()) {
            throw new ApiException(HttpStatus.CONFLICT, "DOCTOR_ASSIGNMENT_CONFLICT", "Assignment not allowed",
                "Only Physician or Doctor staff can be assigned, and only to an active department.");
        }
        if (departmentId != null && !accounts.activeDepartmentExists(departmentId)) {
            throw new RequestValidationException(List.of(
                new FieldViolation("departmentId", "NotFound", "must be an active department")));
        }
        accounts.assignDepartment(current.staffMemberId(), departmentId, actor);
        return accounts.find(accountId).orElseThrow(StaffAccountNotFoundException::new);
    }

    private static void validatePassword(String password, List<FieldViolation> violations) {
        if (password == null || password.isBlank()) {
            violations.add(new FieldViolation("password", "NotBlank", "must not be blank"));
        } else if (password.codePointCount(0, password.length()) < MIN_PASSWORD_LENGTH) {
            violations.add(new FieldViolation("password", "Size", "must be at least " + MIN_PASSWORD_LENGTH + " characters"));
        } else if (password.getBytes(StandardCharsets.UTF_8).length > MAX_PASSWORD_BYTES) {
            violations.add(new FieldViolation("password", "Size", "must be at most " + MAX_PASSWORD_BYTES + " bytes"));
        }
    }

    private static String required(String field, String value, int maxLength, List<FieldViolation> violations) {
        String text = value == null ? "" : value.strip();
        if (text.isEmpty()) {
            violations.add(new FieldViolation(field, "NotBlank", "must not be blank"));
        } else if (text.length() > maxLength) {
            violations.add(new FieldViolation(field, "Size", "size must be between 1 and " + maxLength));
        }
        return text;
    }

    private static String optional(String field, String value, int maxLength, List<FieldViolation> violations) {
        String text = value == null ? "" : value.strip();
        if (text.length() > maxLength) {
            violations.add(new FieldViolation(field, "Size", "size must be at most " + maxLength));
        }
        return text.isEmpty() ? null : text;
    }
}
