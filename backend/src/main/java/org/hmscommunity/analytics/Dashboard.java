package org.hmscommunity.analytics;

import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;
import org.hmscommunity.inpatient.application.BedCapacity.Severity;
import org.hmscommunity.inpatient.application.BedCounts;

/** OpenAPI {@code Dashboard}. İzni olmayan bölüm {@code null}'dır; {@code alerts} yalnızca görülebilen bölümlerden üretilir. */
public record Dashboard(LocalDate from, LocalDate to, LocalDate today, Instant generatedAt, Patients patients,
        Appointments appointments, Admissions admissions, BedCounts beds, Staff staff, Laboratory laboratory, List<Alert> alerts) {

    /** @param registered aralıkta kaydedilen hasta sayısı */
    public record Patients(int total, int registered) {
    }

    public enum Scope {
        /** Hastanenin tamamı. */
        ALL,
        /** Yalnızca isteği yapan hekimin randevuları. */
        OWN
    }

    /** @param departments yalnızca {@link Scope#ALL} için; iptal edilenler hariç toplam sayıya göre sıralı */
    public record Appointments(Scope scope, StatusTotals today, StatusTotals range, List<AppointmentDay> daily,
            List<DepartmentWorkload> departments) {
    }

    /** US-16 (#361): waiting (checked in) and No-Show are counted on their own and are part of the total. */
    public record StatusTotals(int total, int scheduled, int waiting, int inExamination, int completed, int cancelled, int noShow) {
    }

    public record AppointmentDay(LocalDate date, int total, int scheduled, int waiting, int inExamination, int completed, int cancelled,
            int noShow) {
    }

    public record DepartmentWorkload(UUID departmentId, String department, int total, int scheduled, int waiting, int inExamination,
            int completed, int cancelled, int noShow) {
    }

    /** @param current şu an yatan hasta sayısı */
    public record Admissions(int current, int admitted, int discharged, List<AdmissionDay> daily) {
    }

    /** @param inpatients gün sonunda (bugün için şu an) yatan hasta sayısı */
    public record AdmissionDay(LocalDate date, int admissions, int discharges, int inpatients) {
    }

    /** @param coverage haftanın günü × iki saatlik dilim (84 değer): görevde olan ortalama hekim sayısı */
    public record Staff(int activeDoctors, int onDuty, int available, int busy, int onCall, int offDuty,
            List<DepartmentStaff> departments, List<Double> coverage) {
    }

    public record DepartmentStaff(UUID departmentId, String department, int available, int busy, int onCall, int offDuty) {
    }

    /**
     * Aralıkta istenen testlerin şu anki durumu.
     *
     * @param pending sonucu henüz girilmemiş testler
     * @param flags sonuçlanan testlerin referans aralığına göre dağılımı
     */
    public record Laboratory(int pending, int completed, Flags flags, List<LaboratoryDay> daily) {
    }

    public record Flags(int low, int normal, int high) {
    }

    /** O gün istenen testlerin şu anki durumu. */
    public record LaboratoryDay(LocalDate date, int pending, int completed) {
    }

    /**
     * @param code yatak uyarıları ({@code BedCapacity}) veya {@code LAB_RESULTS_DELAYED}, {@code NO_DOCTOR_ON_DUTY},
     *     {@code APPOINTMENTS_NOT_STARTED}
     * @param subject servis veya bölüm adı; hastane geneli uyarıda {@code null}
     */
    public record Alert(String code, Severity severity, String subject, int count) {
    }
}
