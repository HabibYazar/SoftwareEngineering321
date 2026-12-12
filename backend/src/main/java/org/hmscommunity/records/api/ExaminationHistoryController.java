package org.hmscommunity.records.api;

import java.util.List;
import java.util.UUID;
import org.hmscommunity.records.application.ExaminationHistoryService;
import org.hmscommunity.security.AuthenticatedStaff;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** US-18 (#141): hastanın geçmiş muayenelerini en yeniden eskiye listeler. */
@RestController
@RequestMapping("/api/v1/patients/{patientId}/examinations")
class ExaminationHistoryController {

    private final ExaminationHistoryService examinations;

    ExaminationHistoryController(ExaminationHistoryService examinations) {
        this.examinations = examinations;
    }

    @GetMapping
    List<ExaminationSummaryResponse> list(@PathVariable UUID patientId,
            @AuthenticationPrincipal AuthenticatedStaff actor) {
        return examinations.list(patientId, actor).stream()
            .map(ExaminationSummaryResponse::from)
            .toList();
    }
}
