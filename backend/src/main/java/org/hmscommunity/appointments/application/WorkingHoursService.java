package org.hmscommunity.appointments.application;

import java.time.LocalTime;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Pattern;
import java.util.stream.Collectors;
import org.hmscommunity.appointments.application.WorkingHoursRepository.WeeklyRange;
import org.hmscommunity.common.web.ConcurrentUpdateException;
import org.hmscommunity.common.web.FieldViolation;
import org.hmscommunity.common.web.RequestValidationException;
import org.hmscommunity.security.AuthenticatedStaff;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * US-05 / US-11: yöneticinin hekimin haftalık çalışma saatlerini düzenlemesi. Boş slotlar bu saatlerden
 * hesaplandığı için değişiklik randevu ekranına hemen yansır; mevcut randevular değişmez.
 *
 * <p>Kurallar veritabanındakilerle aynıdır: gün 1–7, saatler çeyrek saate hizalı ({@code HH:mm}),
 * başlangıç bitişten önce, aynı gündeki aralıklar çakışmaz (V14, HB006).
 */
@Service
@Transactional
public class WorkingHoursService {

    /** Bir hekimin haftalık programındaki en fazla aralık; daha fazlası yazım hatasıdır. */
    static final int MAX_RANGES = 50;
    static final Pattern QUARTER_HOUR = Pattern.compile("^(?:[01]\\d|2[0-3]):(?:00|15|30|45)$");
    private static final DateTimeFormatter HH_MM = DateTimeFormatter.ofPattern("HH:mm");

    private final WorkingHoursRepository hours;

    public WorkingHoursService(WorkingHoursRepository hours) {
        this.hours = hours;
    }

    @Transactional(readOnly = true)
    public List<WeeklyRange> list(UUID staffMemberId) {
        requirePhysician(staffMemberId);
        return hours.find(staffMemberId);
    }

    /**
     * Haftanın tamamını değiştirir. {@code expected} yöneticinin düzenlemeye başladığı programdır: kayıtlı program o
     * zamandan beri değişmişse hiçbir şey yazılmaz ve 409 {@code CONCURRENT_UPDATE} döner (#192); böylece ikinci
     * yönetici birincinin saatlerini fark etmeden silemez. Zaten istenen program kayıtlıysa (yanıtı kaybolan isteğin
     * yinelenmesi) çakışma sayılmaz.
     *
     * @param expected istemcinin okuduğu aralıklar, sırası önemsiz; {@code null} ise karşılaştırma yapılmaz
     */
    public List<WeeklyRange> replace(UUID staffMemberId, List<RangeInput> input, List<RangeInput> expected,
            AuthenticatedStaff actor) {
        List<WeeklyRange> ranges = validated(input);
        requirePhysician(staffMemberId);
        if (expected != null) {
            hours.lock(staffMemberId);
            List<WeeklyRange> saved = hours.find(staffMemberId);
            if (!saved.equals(ranges) && !matches(saved, expected)) {
                throw new ConcurrentUpdateException();
            }
        }
        hours.replace(staffMemberId, ranges, actor);
        return hours.find(staffMemberId);
    }

    static boolean matches(List<WeeklyRange> saved, List<RangeInput> expected) {
        Set<RangeInput> current = saved.stream()
            .map(range -> new RangeInput(range.dayOfWeek(), format(range.startsAt()), format(range.endsAt())))
            .collect(Collectors.toSet());
        return current.equals(new HashSet<>(expected));
    }

    /** {@code HH:mm} biçimi; API yanıtında kullanılır. */
    public static String format(LocalTime time) {
        return time.format(HH_MM);
    }

    private void requirePhysician(UUID staffMemberId) {
        if (!hours.isPhysician(staffMemberId)) {
            throw new ClinicianNotFoundException();
        }
    }

    static List<WeeklyRange> validated(List<RangeInput> input) {
        if (input == null) {
            throw new RequestValidationException(List.of(new FieldViolation("ranges", "NotNull", "must not be null")));
        }
        List<FieldViolation> violations = new ArrayList<>();
        if (input.size() > MAX_RANGES) {
            violations.add(new FieldViolation("ranges", "Size", "must contain at most " + MAX_RANGES + " ranges"));
        }
        List<WeeklyRange> ranges = new ArrayList<>();
        for (int index = 0; index < input.size() && index < MAX_RANGES; index++) {
            RangeInput range = input.get(index);
            String path = "ranges[" + index + "]";
            if (range == null) {
                violations.add(new FieldViolation(path, "NotNull", "must not be null"));
                continue;
            }
            boolean valid = true;
            if (range.dayOfWeek() == null || range.dayOfWeek() < 1 || range.dayOfWeek() > 7) {
                violations.add(new FieldViolation(path + ".dayOfWeek", "Range", "must be between 1 (Monday) and 7 (Sunday)"));
                valid = false;
            }
            for (String field : List.of("start", "end")) {
                String value = field.equals("start") ? range.start() : range.end();
                if (value == null || !QUARTER_HOUR.matcher(value).matches()) {
                    violations.add(new FieldViolation(path + "." + field, "Pattern", "must be a quarter-hour time (HH:mm)"));
                    valid = false;
                }
            }
            if (!valid) {
                continue;
            }
            LocalTime start = LocalTime.parse(range.start());
            LocalTime end = LocalTime.parse(range.end());
            if (!start.isBefore(end)) {
                violations.add(new FieldViolation(path + ".end", "BeforeStart", "must be after start"));
                continue;
            }
            ranges.add(new WeeklyRange(range.dayOfWeek(), start, end));
        }
        List<WeeklyRange> sorted = ranges.stream()
            .sorted(Comparator.comparingInt(WeeklyRange::dayOfWeek).thenComparing(WeeklyRange::startsAt))
            .toList();
        for (int index = 1; index < sorted.size(); index++) {
            WeeklyRange previous = sorted.get(index - 1);
            WeeklyRange current = sorted.get(index);
            if (previous.dayOfWeek() == current.dayOfWeek() && current.startsAt().isBefore(previous.endsAt())) {
                violations.add(new FieldViolation("ranges", "Overlap",
                    "working hours on day " + current.dayOfWeek() + " must not overlap"));
                break;
            }
        }
        if (!violations.isEmpty()) {
            throw new RequestValidationException(violations);
        }
        return sorted;
    }

    /**
     * OpenAPI {@code WorkingHoursRange}: istekteki ham değerler.
     *
     * @param dayOfWeek ISO gün numarası (1 = Pazartesi … 7 = Pazar)
     */
    public record RangeInput(Integer dayOfWeek, String start, String end) {
    }
}
