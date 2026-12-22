package org.hmscommunity.staff.activity;

import java.time.LocalDate;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** Hekim etkinliği (doktor dizini ve çalışma saatleri analizleri); {@code DOCTOR_DIRECTORY_VIEW} gerekir. */
@RestController
class StaffActivityController {

    private final StaffActivityService activity;

    StaffActivityController(StaffActivityService activity) {
        this.activity = activity;
    }

    @GetMapping("/api/v1/staff/activity")
    StaffActivity activity(@RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to) {
        return activity.activity(from, to);
    }
}
