package org.hmscommunity.staff;

import java.util.Optional;
import java.util.UUID;

/**
 * Oturum açan kullanıcı hesabını ({@code user_accounts.id}) rolünden bağımsız olarak personel kaydına
 * ({@code staff_members.id}) bağlar (#324). Yalnızca kimliği verir, izin vermez; hekim olmayı gerektiren işlemler
 * {@link PhysicianIdentity} kullanır.
 */
public interface StaffIdentity {

    /** Etkin hesabın personel kimliği; hesap yoksa veya etkin değilse boş. */
    Optional<UUID> staffMemberIdOf(UUID accountId);
}
