package org.hmscommunity.appointments.application;

import java.time.Instant;
import java.time.ZoneId;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import org.hmscommunity.appointments.domain.Appointment;
import org.hmscommunity.appointments.domain.AppointmentStatus;
import org.hmscommunity.appointments.domain.AvailablePeriod;
import org.hmscommunity.appointments.domain.TimeSlot;
import org.hmscommunity.security.AuthenticatedStaff;

/**
 * Randevu kalıcılığı için port; üretim uygulaması PostgreSQL'dir (V6 migration'ı).
 *
 * <p>Yazan metotlar işlemi yapan personeli alır; veritabanı izin, durum, geçmiş zaman, çalışma saati ve
 * çakışma kurallarını aynı işlemde yeniden denetler ve denetim kaydını tetikleyiciyle yazar.
 */
public interface AppointmentRepository {

    /** Çalışma saatlerinin ve "bugün"ün yorumlandığı hastane saat dilimi. */
    ZoneId hospitalZone();

    /** Doktor dizininde listelenen (etkin departmana bağlı, hesabı devre dışı olmayan) hekim mi? */
    boolean isBookable(UUID clinicianId);

    /**
     * #320: {@code [from, to)} içinde hekimin müsait dönemleri: haftalık çalışma saatleri ve vardiyalar
     * (V20 {@code physician_available_periods}), pencereyle kesilmiş, başlangıca göre sıralı.
     */
    List<AvailablePeriod> availablePeriods(UUID clinicianId, Instant from, Instant to);

    /** [from, to) aralığında iptal edilmemiş randevuların başlangıçları. */
    Set<Instant> occupiedStarts(UUID clinicianId, Instant from, Instant to);

    /**
     * #305: hastanın bu başlangıç saatinde iptal edilmemiş başka bir randevusu var mı (doktor fark etmez)?
     *
     * @param exceptAppointmentId taşınan randevunun kendisi; yeni randevuda {@code null}
     */
    boolean patientHasActiveAppointment(UUID patientId, Instant startsAt, UUID exceptAppointmentId);

    /** Yeni randevuyu ekler; slot bu arada dolmuşsa {@link SlotUnavailableException} fırlatır. */
    Appointment insert(Appointment appointment, AuthenticatedStaff actor);

    /**
     * Randevuyu satır kilidiyle okur; kilit işlem bitene kadar tutulur. Böylece aynı randevuyu iptal eden,
     * taşıyan veya muayeneye alan eşzamanlı işlemler sıraya girer ve güncel durumu görür.
     */
    Optional<Appointment> findForUpdate(UUID id);

    /**
     * Randevuyu aynı doktorun başka bir slotuna taşır. Tek bir UPDATE olduğu için yeni slot doluysa
     * ({@link SlotUnavailableException}) eski slot olduğu gibi kalır; arada iki slotun da boş olduğu bir an yoktur.
     */
    Appointment move(UUID id, TimeSlot slot, AuthenticatedStaff actor);

    /** Previously booked doctors, including deactivated staff. */
    default List<HistoricalClinician> historicalClinicians() {
        return List.of();
    }

    /** @param bookable yeni randevu alınabilir mi (FR-12.8): hesabı etkin, hekim rolünde ve bir departmana atanmış */
    record HistoricalClinician(UUID id, String displayName, boolean bookable) {}

    /** Doktorun [from, to) aralığındaki, iptal edilenler dahil tüm randevuları; başlangıç zamanına göre sıralı. */
    List<ScheduledAppointment> schedule(UUID clinicianId, Instant from, Instant to);

    /** Randevuyu iptal eder; slot kısmi indeksin dışında kaldığı için yeniden alınabilir olur. */
    Appointment cancel(UUID id, AuthenticatedStaff actor);

    /**
     * US-16 (#361): records arrival (WAITING) or absence (NO_SHOW). The database checks the transition and the
     * permission again and logs it with the old and new status (V27, V29).
     */
    Appointment changeStatus(UUID id, AppointmentStatus status, AuthenticatedStaff actor);
}
