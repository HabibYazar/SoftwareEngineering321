package org.hmscommunity.records.api;

import java.time.LocalDate;
import java.util.List;
import java.util.UUID;
import org.hmscommunity.records.application.MedicationInput;
import org.hmscommunity.records.application.MedicationService;
import org.hmscommunity.security.AuthenticatedStaff;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/** US-17.3 (#133): ilaç geçmişi uç noktaları. */
@RestController
@RequestMapping("/api/v1/patients/{patientId}/medications")
class MedicationController {

    private final MedicationService medications;

    MedicationController(MedicationService medications) {
        this.medications = medications;
    }

    @GetMapping
    List<MedicationResponse> list(@PathVariable UUID patientId, @AuthenticationPrincipal AuthenticatedStaff actor) {
        LocalDate today = medications.today();
        return medications.list(patientId, actor).stream()
            .map(medication -> MedicationResponse.from(medication, today)).toList();
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    MedicationResponse add(@PathVariable UUID patientId, @RequestBody MedicationInput input,
            @AuthenticationPrincipal AuthenticatedStaff actor) {
        return MedicationResponse.from(medications.add(patientId, input, actor), medications.today());
    }

    @PutMapping("/{medicationId}")
    MedicationResponse update(@PathVariable UUID patientId, @PathVariable UUID medicationId,
            @RequestBody MedicationInput input, @AuthenticationPrincipal AuthenticatedStaff actor) {
        return MedicationResponse.from(medications.update(patientId, medicationId, input, actor), medications.today());
    }
}
