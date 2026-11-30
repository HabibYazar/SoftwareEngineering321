package org.hmscommunity.records.api;

import java.util.UUID;
import org.hmscommunity.records.application.MedicalHistoryInput;
import org.hmscommunity.records.application.MedicalHistoryService;
import org.hmscommunity.security.AuthenticatedStaff;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** US-17.2 (#126): tıbbi geçmiş ve alerji uç noktaları. */
@RestController
@RequestMapping("/api/v1/patients/{patientId}/medical-history")
class MedicalHistoryController {

    private final MedicalHistoryService histories;

    MedicalHistoryController(MedicalHistoryService histories) {
        this.histories = histories;
    }

    @GetMapping
    MedicalHistoryResponse get(@PathVariable UUID patientId, @AuthenticationPrincipal AuthenticatedStaff actor) {
        return MedicalHistoryResponse.from(histories.get(patientId, actor));
    }

    @PutMapping
    MedicalHistoryResponse record(@PathVariable UUID patientId, @RequestBody MedicalHistoryInput input,
            @AuthenticationPrincipal AuthenticatedStaff actor) {
        return MedicalHistoryResponse.from(histories.record(patientId, input, actor));
    }
}
