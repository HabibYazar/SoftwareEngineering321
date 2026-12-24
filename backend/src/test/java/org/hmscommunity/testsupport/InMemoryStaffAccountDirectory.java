package org.hmscommunity.testsupport;

import java.nio.charset.StandardCharsets;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import org.hmscommunity.security.StaffRole;
import org.hmscommunity.security.authentication.StaffAccount;
import org.hmscommunity.security.authentication.StaffAccountDirectory;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;

/**
 * Veritabanısız testlerde personel hesaplarını taklit eden test dublörü.
 * Parolalar üretim ile aynı biçimde BCrypt özeti olarak saklanır (testi hızlandırmak için düşük maliyetle);
 * kullanıcı adı, veritabanındaki {@code lower(username)} kuralı gibi büyük/küçük harf duyarsız eşleşir.
 */
public class InMemoryStaffAccountDirectory implements StaffAccountDirectory {

    private static final BCryptPasswordEncoder ENCODER = new BCryptPasswordEncoder(4);
    private static final Map<StaffRole, String> SEEDED_HASHES = new ConcurrentHashMap<>();

    private final Map<String, StaffAccount> accounts = new ConcurrentHashMap<>();

    public InMemoryStaffAccountDirectory() {
        resetToSyntheticAccounts();
    }

    /** Her rol için bir sentetik hesap oluşturur; testler arasında durumu sıfırlamak için kullanılır. */
    public final void resetToSyntheticAccounts() {
        accounts.clear();
        for (StaffRole role : StaffRole.values()) {
            String hash = SEEDED_HASHES.computeIfAbsent(role, r -> ENCODER.encode(SyntheticStaff.PASSWORD));
            String username = SyntheticStaff.username(role);
            accounts.put(key(username), new StaffAccount(stableId(username), username, hash, role));
        }
    }

    public StaffAccount add(String username, String rawPassword, StaffRole role) {
        StaffAccount account = new StaffAccount(stableId(username), username, ENCODER.encode(rawPassword), role);
        accounts.put(key(username), account);
        return account;
    }

    /** An account created or reset by an administrator: its password is temporary (#341). */
    public StaffAccount addWithTemporaryPassword(String username, String rawPassword, StaffRole role) {
        StaffAccount account = new StaffAccount(stableId(username), username, ENCODER.encode(rawPassword), role, true);
        accounts.put(key(username), account);
        return account;
    }

    /** Like {@code auth_change_own_password}: stores the hash and clears the temporary-password mark. */
    public StaffAccount replacePassword(UUID accountId, String passwordHash) {
        StaffAccount current = accounts.values().stream().filter(a -> a.id().equals(accountId)).findFirst().orElseThrow();
        StaffAccount changed = new StaffAccount(current.id(), current.username(), passwordHash, current.role(), false);
        accounts.put(key(current.username()), changed);
        return changed;
    }

    public StaffAccount get(StaffRole role) {
        return accounts.get(key(SyntheticStaff.username(role)));
    }

    @Override
    public Optional<StaffAccount> findByUsername(String username) {
        return Optional.ofNullable(accounts.get(key(username)));
    }

    private static String key(String username) {
        return username.toLowerCase(Locale.ROOT);
    }

    private static UUID stableId(String username) {
        return UUID.nameUUIDFromBytes(("staff:" + username).getBytes(StandardCharsets.UTF_8));
    }
}
