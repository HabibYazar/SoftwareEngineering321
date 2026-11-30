package org.hmscommunity.appointments.application;

import java.time.DayOfWeek;
import java.time.Instant;
import java.time.ZoneId;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import org.hmscommunity.appointments.domain.Appointment;
import org.hmscommunity.appointments.domain.WorkingInterval;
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

    List<WorkingInterval> workingHours(UUID clinicianId, DayOfWeek day);

    /** [from, to) aralığında iptal edilmemiş randevuların başlangıçları. */
    Set<Instant> occupiedStarts(UUID clinicianId, Instant from, Instant to);

    /** Yeni randevuyu ekler; slot bu arada dolmuşsa {@link SlotUnavailableException} fırlatır. */
    Appointment insert(Appointment appointment, AuthenticatedStaff actor);
}
