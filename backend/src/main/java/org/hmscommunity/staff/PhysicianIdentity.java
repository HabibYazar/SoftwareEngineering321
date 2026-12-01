package org.hmscommunity.staff;

import java.util.Optional;
import java.util.UUID;

/**
 * Oturum açan kullanıcı hesabını ({@code user_accounts.id}) hekimin personel kaydına
 * ({@code staff_members.id}, API'de {@code clinicianId}) bağlar (US-14, #102).
 */
public interface PhysicianIdentity {

    /** Hesap etkin bir hekime aitse personel kimliği; değilse boş. */
    Optional<UUID> physicianIdOf(UUID accountId);
}
