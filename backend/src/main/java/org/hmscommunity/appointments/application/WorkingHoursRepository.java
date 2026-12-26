package org.hmscommunity.appointments.application;

import java.time.LocalTime;
import java.util.List;
import java.util.UUID;
import org.hmscommunity.security.AuthenticatedStaff;

/** Hekimlerin haftalık çalışma saatleri ({@code physician_working_hours}; V6, V14). */
public interface WorkingHoursRepository {

    /** Kimlik, hekim rolündeki bir personel kaydı mı? (Departman ataması gerekmez.) */
    boolean isPhysician(UUID staffMemberId);

    /** Haftanın gününe, sonra başlangıç saatine göre sıralı. */
    List<WeeklyRange> find(UUID staffMemberId);

    /**
     * Hekimin programını işlem bitene kadar kilitler. Kilitten sonraki {@link #find}, kilidi önce alan işlemin
     * kaydettiği programı görür; karşılaştırma ve yazma arasına başka bir kayıt giremez.
     */
    void lock(UUID staffMemberId);

    /**
     * Haftalık programı verilen aralıklarla değiştirir: artık olmayanları siler, yenileri ekler, aynı kalanlara
     * dokunmaz (böylece denetim kaydında yalnızca gerçek değişiklikler görünür).
     */
    void replace(UUID staffMemberId, List<WeeklyRange> ranges, AuthenticatedStaff actor);

    /** ISO gün numarası (1 = Pazartesi … 7 = Pazar) ve hastanenin yerel saatiyle aralık. */
    record WeeklyRange(int dayOfWeek, LocalTime startsAt, LocalTime endsAt) {
    }
}
