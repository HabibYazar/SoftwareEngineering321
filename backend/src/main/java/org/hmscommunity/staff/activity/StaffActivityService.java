package org.hmscommunity.staff.activity;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.temporal.ChronoUnit;
import java.util.Arrays;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import org.hmscommunity.common.DateRange;
import org.hmscommunity.common.HospitalTime;
import org.hmscommunity.staff.activity.DutyCalendar.Period;
import org.hmscommunity.staff.activity.DutyCalendar.Shift;
import org.hmscommunity.staff.activity.DutyCalendar.WeeklyHours;
import org.hmscommunity.staff.activity.StaffActivity.AppointmentTotals;
import org.hmscommunity.staff.activity.StaffActivity.Availability;
import org.hmscommunity.staff.activity.StaffActivity.DoctorActivity;
import org.hmscommunity.staff.activity.StaffActivityRepository.AppointmentCount;
import org.hmscommunity.staff.activity.StaffActivityRepository.Doctor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** Doktor dizini, çalışma saatleri ve gösterge panelinin ortak hekim etkinliği hesabı. */
@Service
public class StaffActivityService {

    private static final int LOOKAHEAD_DAYS = 14;

    private final StaffActivityRepository repository;
    private final HospitalTime hospitalTime;
    private final Clock clock;

    StaffActivityService(StaffActivityRepository repository, HospitalTime hospitalTime, Clock clock) {
        this.repository = repository;
        this.hospitalTime = hospitalTime;
        this.clock = clock;
    }

    @Transactional(readOnly = true)
    public StaffActivity activity(LocalDate from, LocalDate to) {
        ZoneId zone = hospitalTime.zone();
        LocalDate today = LocalDate.now(clock.withZone(zone));
        return activity(DateRange.of(from, to, today, zone));
    }

    @Transactional(readOnly = true)
    public StaffActivity activity(DateRange range) {
        Instant now = clock.instant();
        LocalDate today = now.atZone(range.zone()).toLocalDate();
        // Dünden başlar: gece yarısını aşan nöbet de "şu an görevde" sayılır.
        DateRange current = new DateRange(today.minusDays(1), today.plusDays(LOOKAHEAD_DAYS), range.zone());

        List<Doctor> doctors = repository.doctors();
        Map<UUID, List<WeeklyHours>> weekly = repository.weeklyHours();
        Map<UUID, List<Shift>> shifts = repository.shifts(earlier(range.start(), current.start()), later(range.end(), current.end()));
        Set<UUID> examining = repository.examining(today, range.zone());
        Map<UUID, int[]> daily = new HashMap<>();
        Map<UUID, Map<String, Integer>> statuses = new HashMap<>();
        int days = range.dates().size();
        for (AppointmentCount count : repository.appointments(range)) {
            statuses.computeIfAbsent(count.physicianId(), id -> new HashMap<>()).merge(count.status(), count.count(), Integer::sum);
            if (!"CANCELLED".equals(count.status())) {
                daily.computeIfAbsent(count.physicianId(), id -> new int[days])
                    [(int) ChronoUnit.DAYS.between(range.from(), count.date())] += count.count();
            }
        }
        return new StaffActivity(range.from(), range.to(), now, range.dates(), doctors.stream()
            .map(doctor -> doctor(doctor, range, current, now, weekly.getOrDefault(doctor.id(), List.of()),
                shifts.getOrDefault(doctor.id(), List.of()), examining.contains(doctor.id()),
                statuses.getOrDefault(doctor.id(), Map.of()), daily.getOrDefault(doctor.id(), new int[days])))
            .toList());
    }

    private static DoctorActivity doctor(Doctor doctor, DateRange range, DateRange current, Instant now, List<WeeklyHours> weekly,
            List<Shift> shifts, boolean examining, Map<String, Integer> statuses, int[] dailyAppointments) {
        List<Period> planned = DutyCalendar.periods(range, weekly, shifts);
        int[] dailyMinutes = DutyCalendar.minutesPerDay(range, planned);
        int scheduled = Arrays.stream(dailyMinutes).sum();

        List<Period> upcoming = DutyCalendar.periods(current, weekly, shifts);
        Optional<Period> onDuty = upcoming.stream().filter(period -> period.contains(now)).findFirst();
        boolean regular = DutyCalendar.periods(current, weekly, shifts.stream().filter(shift -> !"ON_CALL".equals(shift.type())).toList())
            .stream().anyMatch(period -> period.contains(now));
        Availability availability = examining ? Availability.BUSY
            : onDuty.isEmpty() ? Availability.OFF_DUTY
            : regular ? Availability.AVAILABLE : Availability.ON_CALL;
        Instant nextDuty = onDuty.isPresent() ? null
            : upcoming.stream().map(Period::startsAt).filter(start -> start.isAfter(now)).findFirst().orElse(null);

        List<Shift> inRange = shifts.stream()
            .filter(shift -> shift.startsAt().isBefore(range.end()) && shift.endsAt().isAfter(range.start())).toList();
        List<Integer> shiftMinutes = inRange.stream().map(shift -> (int) shift.minutes()).toList();
        Integer averageShift = shiftMinutes.isEmpty() ? null
            : (int) Math.round(shiftMinutes.stream().mapToInt(Integer::intValue).average().orElse(0));
        int days = dailyMinutes.length;
        int appointmentTotal = statuses.values().stream().mapToInt(Integer::intValue).sum();
        return new DoctorActivity(doctor.id(), doctor.displayName(), doctor.departmentId(), doctor.department(), doctor.specialty(),
            availability, onDuty.map(Period::endsAt).orElse(null), nextDuty, scheduled, (int) Math.round(scheduled * 7.0 / days),
            inRange.size(), count(inRange, "DAY"), count(inRange, "NIGHT"), count(inRange, "ON_CALL"), shiftMinutes, averageShift,
            new AppointmentTotals(appointmentTotal, statuses.getOrDefault("SCHEDULED", 0), statuses.getOrDefault("WAITING", 0),
                statuses.getOrDefault("IN_EXAMINATION", 0), statuses.getOrDefault("COMPLETED", 0), statuses.getOrDefault("CANCELLED", 0),
                statuses.getOrDefault("NO_SHOW", 0)),
            dailyMinutes, dailyAppointments, DutyCalendar.weeklyCoverage(range, planned));
    }

    private static int count(List<Shift> shifts, String type) {
        return (int) shifts.stream().filter(shift -> type.equals(shift.type())).count();
    }

    private static Instant earlier(Instant first, Instant second) {
        return first.isBefore(second) ? first : second;
    }

    private static Instant later(Instant first, Instant second) {
        return first.isAfter(second) ? first : second;
    }
}
