package org.hmscommunity.analytics;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.stream.IntStream;
import org.hmscommunity.analytics.Dashboard.AdmissionDay;
import org.hmscommunity.analytics.Dashboard.Admissions;
import org.hmscommunity.analytics.Dashboard.Alert;
import org.hmscommunity.analytics.Dashboard.AppointmentDay;
import org.hmscommunity.analytics.Dashboard.Appointments;
import org.hmscommunity.analytics.Dashboard.DepartmentStaff;
import org.hmscommunity.analytics.Dashboard.DepartmentWorkload;
import org.hmscommunity.analytics.Dashboard.Flags;
import org.hmscommunity.analytics.Dashboard.Laboratory;
import org.hmscommunity.analytics.Dashboard.LaboratoryDay;
import org.hmscommunity.analytics.Dashboard.Scope;
import org.hmscommunity.analytics.Dashboard.Staff;
import org.hmscommunity.analytics.Dashboard.StatusTotals;
import org.hmscommunity.analytics.DashboardRepository.AppointmentCount;
import org.hmscommunity.analytics.DashboardRepository.LaboratoryCount;
import org.hmscommunity.common.DateRange;
import org.hmscommunity.common.HospitalTime;
import org.hmscommunity.inpatient.application.BedCapacity;
import org.hmscommunity.inpatient.application.BedCapacity.Severity;
import org.hmscommunity.inpatient.application.BedCapacityService;
import org.hmscommunity.security.AuthenticatedStaff;
import org.hmscommunity.security.authorization.Permission;
import org.hmscommunity.staff.PhysicianIdentity;
import org.hmscommunity.staff.activity.StaffActivity.Availability;
import org.hmscommunity.staff.activity.StaffActivity.DoctorActivity;
import org.hmscommunity.staff.activity.StaffActivityService;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** Gösterge panelini tek okuma işleminde, personelin izinlerine göre derler. */
@Service
public class DashboardService {

    static final Duration LAB_TARGET = Duration.ofHours(24);
    /** Randevu bu süre içinde başlatılmadıysa uyarı verilir. */
    static final Duration START_TOLERANCE = Duration.ofMinutes(30);

    private static final Set<Permission> LABORATORY = Set.of(Permission.LAB_REQUEST_CREATE, Permission.LAB_WORKLIST_VIEW,
        Permission.LAB_RESULT_ENTER, Permission.LAB_RESULT_VIEW);

    private final DashboardRepository repository;
    private final StaffActivityService staffActivity;
    private final BedCapacityService bedCapacity;
    private final PhysicianIdentity physicians;
    private final HospitalTime hospitalTime;
    private final Clock clock;

    DashboardService(DashboardRepository repository, StaffActivityService staffActivity, BedCapacityService bedCapacity,
            PhysicianIdentity physicians, HospitalTime hospitalTime, Clock clock) {
        this.repository = repository;
        this.staffActivity = staffActivity;
        this.bedCapacity = bedCapacity;
        this.physicians = physicians;
        this.hospitalTime = hospitalTime;
        this.clock = clock;
    }

    @Transactional(readOnly = true)
    public Dashboard dashboard(LocalDate from, LocalDate to, Set<Permission> permissions, AuthenticatedStaff actor) {
        ZoneId zone = hospitalTime.zone();
        Instant now = clock.instant();
        LocalDate today = now.atZone(zone).toLocalDate();
        DateRange range = DateRange.of(from, to, today, zone);
        List<Alert> alerts = new ArrayList<>();

        Appointments appointments = null;
        if (permissions.contains(Permission.APPOINTMENT_VIEW)) {
            appointments = appointments(range, today, now, null, alerts);
        } else if (permissions.contains(Permission.APPOINTMENT_VIEW_OWN)) {
            UUID physicianId = physicians.physicianIdOf(actor.accountId()).orElse(null);
            appointments = physicianId == null ? null : appointments(range, today, now, physicianId, alerts);
        }
        BedCapacity beds = null;
        if (permissions.contains(Permission.WARD_OCCUPANCY_VIEW)) {
            beds = bedCapacity.snapshot();
            beds.alerts().forEach(alert -> alerts.add(new Alert(alert.code(), alert.severity(), alert.wardName(), alert.count())));
        }
        Admissions admissions = permissions.contains(Permission.ADMISSION_VIEW) ? admissions(range, now) : null;
        Staff staff = permissions.contains(Permission.DOCTOR_DIRECTORY_VIEW) ? staff(range, alerts) : null;
        Laboratory laboratory = permissions.stream().anyMatch(LABORATORY::contains) ? laboratory(range, now, alerts) : null;
        alerts.sort(Comparator.comparing(Alert::severity));
        return new Dashboard(range.from(), range.to(), today, now,
            permissions.contains(Permission.PATIENT_VIEW) ? repository.patients(range) : null, appointments, admissions,
            beds == null ? null : beds.totals(), staff, laboratory, List.copyOf(alerts));
    }

    private Appointments appointments(DateRange range, LocalDate today, Instant now, UUID physicianId, List<Alert> alerts) {
        List<AppointmentCount> counts = repository.appointments(range, physicianId);
        List<AppointmentCount> todayCounts = !today.isBefore(range.from()) && !today.isAfter(range.to())
            ? counts.stream().filter(count -> today.equals(count.date())).toList()
            : repository.appointments(new DateRange(today, today, range.zone()), physicianId);
        Map<LocalDate, List<AppointmentCount>> byDay = group(counts, AppointmentCount::date);
        List<AppointmentDay> daily = range.dates().stream().map(date -> {
            StatusTotals totals = totals(byDay.getOrDefault(date, List.of()));
            return new AppointmentDay(date, totals.total(), totals.scheduled(), totals.waiting(), totals.inExamination(), totals.completed(),
                totals.cancelled(), totals.noShow());
        }).toList();
        List<DepartmentWorkload> departments = physicianId != null ? List.of()
            : group(counts.stream().filter(count -> count.departmentId() != null).toList(), AppointmentCount::departmentId).values().stream()
                .map(group -> {
                    StatusTotals totals = totals(group);
                    return new DepartmentWorkload(group.get(0).departmentId(), group.get(0).department(), totals.total(), totals.scheduled(),
                        totals.waiting(), totals.inExamination(), totals.completed(), totals.cancelled(), totals.noShow());
                })
                .sorted(Comparator.comparingInt((DepartmentWorkload row) -> row.cancelled() - row.total())
                    .thenComparing(DepartmentWorkload::department))
                .toList();
        int late = repository.notStarted(today.atStartOfDay(range.zone()).toInstant(), now.minus(START_TOLERANCE), physicianId);
        if (late > 0) {
            alerts.add(new Alert("APPOINTMENTS_NOT_STARTED", Severity.WARNING, null, late));
        }
        return new Appointments(physicianId == null ? Scope.ALL : Scope.OWN, totals(todayCounts), totals(counts), daily, departments);
    }

    private Admissions admissions(DateRange range, Instant now) {
        List<AdmissionDay> daily = repository.admissions(range, now);
        return new Admissions(repository.currentInpatients(), daily.stream().mapToInt(AdmissionDay::admissions).sum(),
            daily.stream().mapToInt(AdmissionDay::discharges).sum(), daily);
    }

    private Staff staff(DateRange range, List<Alert> alerts) {
        List<DoctorActivity> doctors = staffActivity.activity(range).doctors();
        List<DepartmentStaff> departments = group(doctors, DoctorActivity::departmentId).values().stream()
            .map(group -> new DepartmentStaff(group.get(0).departmentId(), group.get(0).department(), count(group, Availability.AVAILABLE),
                count(group, Availability.BUSY), count(group, Availability.ON_CALL), count(group, Availability.OFF_DUTY)))
            .sorted(Comparator.comparing(DepartmentStaff::department))
            .toList();
        departments.stream().filter(row -> row.available() + row.busy() + row.onCall() == 0)
            .forEach(row -> alerts.add(new Alert("NO_DOCTOR_ON_DUTY", Severity.WARNING, row.department(), row.offDuty())));
        List<Double> coverage = doctors.isEmpty() ? List.of() : IntStream.range(0, doctors.get(0).coverage().length)
            .mapToObj(index -> Math.round(doctors.stream().mapToInt(doctor -> doctor.coverage()[index]).sum() / 10.0) / 10.0).toList();
        int offDuty = count(doctors, Availability.OFF_DUTY);
        return new Staff(doctors.size(), doctors.size() - offDuty, count(doctors, Availability.AVAILABLE), count(doctors, Availability.BUSY),
            count(doctors, Availability.ON_CALL), offDuty, departments, coverage);
    }

    private Laboratory laboratory(DateRange range, Instant now, List<Alert> alerts) {
        List<LaboratoryCount> counts = repository.laboratory(range);
        Map<LocalDate, List<LaboratoryCount>> byDay = group(counts, LaboratoryCount::date);
        List<LaboratoryDay> daily = range.dates().stream()
            .map(date -> new LaboratoryDay(date, labCount(byDay.getOrDefault(date, List.of()), "REQUESTED"),
                labCount(byDay.getOrDefault(date, List.of()), "COMPLETED")))
            .toList();
        int delayed = repository.laboratoryPendingSince(now.minus(LAB_TARGET));
        if (delayed > 0) {
            alerts.add(new Alert("LAB_RESULTS_DELAYED", Severity.WARNING, null, delayed));
        }
        return new Laboratory(labCount(counts, "REQUESTED"), labCount(counts, "COMPLETED"),
            new Flags(flag(counts, "LOW"), flag(counts, "NORMAL"), flag(counts, "HIGH")), daily);
    }

    private static StatusTotals totals(Collection<AppointmentCount> counts) {
        int scheduled = status(counts, "SCHEDULED");
        int waiting = status(counts, "WAITING");
        int examining = status(counts, "IN_EXAMINATION");
        int completed = status(counts, "COMPLETED");
        int cancelled = status(counts, "CANCELLED");
        int noShow = status(counts, "NO_SHOW");
        return new StatusTotals(scheduled + waiting + examining + completed + cancelled + noShow, scheduled, waiting, examining, completed,
            cancelled, noShow);
    }

    private static int status(Collection<AppointmentCount> counts, String status) {
        return counts.stream().filter(count -> status.equals(count.status())).mapToInt(AppointmentCount::count).sum();
    }

    private static int labCount(Collection<LaboratoryCount> counts, String status) {
        return counts.stream().filter(count -> status.equals(count.status())).mapToInt(LaboratoryCount::count).sum();
    }

    private static int flag(Collection<LaboratoryCount> counts, String flag) {
        return counts.stream().filter(count -> flag.equals(count.flag())).mapToInt(LaboratoryCount::count).sum();
    }

    private static int count(List<DoctorActivity> doctors, Availability availability) {
        return (int) doctors.stream().filter(doctor -> doctor.availability() == availability).count();
    }

    private static <K, V> Map<K, List<V>> group(Collection<V> values, java.util.function.Function<V, K> key) {
        Map<K, List<V>> groups = new LinkedHashMap<>();
        values.forEach(value -> groups.computeIfAbsent(key.apply(value), ignored -> new ArrayList<>()).add(value));
        return groups;
    }
}
