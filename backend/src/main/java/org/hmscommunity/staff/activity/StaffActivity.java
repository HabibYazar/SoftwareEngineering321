package org.hmscommunity.staff.activity;

import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

/**
 * OpenAPI {@code StaffActivity}: seçilen aralıkta hekimlerin planlı görev süresi, vardiyaları, randevu sayıları ve
 * şu anki durumu. Süreler planlanan süredir; hasta bilgisi içermez.
 *
 * @param dates {@code dailyMinutes} ve {@code dailyAppointments} dizilerinin günleri
 */
public record StaffActivity(LocalDate from, LocalDate to, Instant generatedAt, List<LocalDate> dates,
        List<DoctorActivity> doctors) {

    public enum Availability {
        /** Görevde ve muayenede değil. */
        AVAILABLE,
        /** Şu an muayenede. */
        BUSY,
        /** Yalnızca nöbette. */
        ON_CALL,
        OFF_DUTY
    }

    /**
     * @param dutyUntil görevdeyse kesintisiz görevin bitişi, değilse {@code null}
     * @param nextDutyAt görevde değilse 14 gün içindeki sonraki görevin başlangıcı
     * @param weeklyAverageMinutes aralığın haftaya oranlanmış ortalaması
     * @param shiftMinutes aralıkla kesişen her vardiyanın tam süresi
     * @param averageShiftMinutes vardiyası yoksa {@code null}
     * @param coverage haftanın günü × iki saatlik dilim (84 değer): görevde olma yüzdesi
     */
    public record DoctorActivity(UUID id, String displayName, UUID departmentId, String department, String specialty,
            Availability availability, Instant dutyUntil, Instant nextDutyAt, int scheduledMinutes, int weeklyAverageMinutes,
            int shiftCount, int dayShiftCount, int nightShiftCount, int onCallShiftCount, List<Integer> shiftMinutes,
            Integer averageShiftMinutes, AppointmentTotals appointments, int[] dailyMinutes, int[] dailyAppointments,
            int[] coverage) {

        public boolean onDuty() {
            return availability != Availability.OFF_DUTY;
        }
    }

    public record AppointmentTotals(int total, int scheduled, int waiting, int inExamination, int completed, int cancelled, int noShow) {
    }
}
