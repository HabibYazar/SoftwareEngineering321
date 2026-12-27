package org.hmscommunity.appointments.api;

import java.util.List;
import java.util.UUID;
import org.hmscommunity.appointments.application.WorkingHoursRepository.WeeklyRange;
import org.hmscommunity.appointments.application.WorkingHoursService;
import org.hmscommunity.appointments.application.WorkingHoursService.RangeInput;
import org.hmscommunity.security.AuthenticatedStaff;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

/**
 * US-05 / US-11: hekimin haftalık çalışma saatleri. Erişim {@code DEPARTMENT_MANAGE} iznine bağlıdır;
 * veritabanı yazmalarda aynı izni ayrıca denetler.
 */
@RestController
class WorkingHoursController {

    private final WorkingHoursService workingHours;

    WorkingHoursController(WorkingHoursService workingHours) {
        this.workingHours = workingHours;
    }

    @GetMapping("/api/v1/staff/{staffMemberId}/working-hours")
    WorkingHoursResponse list(@PathVariable UUID staffMemberId) {
        return WorkingHoursResponse.from(workingHours.list(staffMemberId));
    }

    @PutMapping("/api/v1/staff/{staffMemberId}/working-hours")
    WorkingHoursResponse replace(@PathVariable UUID staffMemberId, @RequestBody WorkingHoursRequest input,
            @AuthenticationPrincipal AuthenticatedStaff actor) {
        return WorkingHoursResponse.from(workingHours.replace(staffMemberId, input.ranges(), input.expectedRanges(), actor));
    }

    /**
     * OpenAPI {@code WorkingHoursChanges}: haftalık programın tamamı.
     *
     * @param expectedRanges istemcinin düzenlemeden önce okuduğu program (#192); verilmezse karşılaştırılmaz
     */
    record WorkingHoursRequest(List<RangeInput> ranges, List<RangeInput> expectedRanges) {
    }

    /** OpenAPI {@code WorkingHours} (yanıt). */
    record WorkingHoursResponse(List<RangeResponse> ranges) {
        static WorkingHoursResponse from(List<WeeklyRange> ranges) {
            return new WorkingHoursResponse(ranges.stream().map(range -> new RangeResponse(range.dayOfWeek(),
                WorkingHoursService.format(range.startsAt()), WorkingHoursService.format(range.endsAt()))).toList());
        }
    }

    /** OpenAPI {@code WorkingHoursRange}. */
    record RangeResponse(int dayOfWeek, String start, String end) {
    }
}
