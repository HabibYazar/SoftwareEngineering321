package org.hmscommunity.outpatient;

import jakarta.validation.Valid;
import java.util.UUID;
import org.hmscommunity.security.AuthenticatedStaff;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/** US-15 (#108): muayene başlatma ve tamamlama uç noktaları. */
@RestController
@RequestMapping("/api/v1/encounters")
class EncounterController {

    private final EncounterService encounters;

    EncounterController(EncounterService encounters) {
        this.encounters = encounters;
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    EncounterResponse start(@Valid @RequestBody StartEncounterRequest request,
            @AuthenticationPrincipal AuthenticatedStaff actor) {
        return EncounterResponse.from(encounters.start(request.appointmentId(), actor));
    }

    @PatchMapping("/{encounterId}")
    EncounterResponse complete(@PathVariable UUID encounterId, @Valid @RequestBody CompleteEncounterRequest request,
            @AuthenticationPrincipal AuthenticatedStaff actor) {
        return EncounterResponse.from(encounters.complete(encounterId, request.status(), actor));
    }
}
