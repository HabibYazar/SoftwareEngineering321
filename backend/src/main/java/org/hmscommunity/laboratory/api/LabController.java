package org.hmscommunity.laboratory.api;

import java.util.List;
import java.util.UUID;
import org.hmscommunity.laboratory.application.LabService;
import org.hmscommunity.security.AuthenticatedStaff;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/** US-19 to US-21 (#153): laboratory catalog, requests, worklist and results. */
@RestController
@RequestMapping("/api/v1")
class LabController {

    private final LabService lab;

    LabController(LabService lab) {
        this.lab = lab;
    }

    @GetMapping("/lab-tests")
    List<LabTestResponse> catalog() {
        return lab.catalog().stream().map(LabTestResponse::from).toList();
    }

    /** US-20: pending requests for the laboratory worklist. */
    @GetMapping("/lab-orders/pending")
    List<LabOrderResponse> worklist(@AuthenticationPrincipal AuthenticatedStaff actor) {
        return lab.worklist(actor).stream().map(LabOrderResponse::from).toList();
    }

    /** US-19/US-21: requests and results of one examination. */
    @GetMapping("/lab-orders")
    List<LabOrderResponse> byEncounter(@RequestParam UUID encounterId, @AuthenticationPrincipal AuthenticatedStaff actor) {
        return lab.byEncounter(encounterId, actor).stream().map(LabOrderResponse::from).toList();
    }

    @PostMapping("/lab-orders")
    @ResponseStatus(HttpStatus.CREATED)
    LabOrderResponse request(@RequestBody LabOrderRequest body, @AuthenticationPrincipal AuthenticatedStaff actor) {
        return LabOrderResponse.from(lab.request(body.encounterId(), body.testCode(), actor));
    }

    @PostMapping("/lab-orders/{orderId}/results")
    @ResponseStatus(HttpStatus.CREATED)
    LabResultResponse enterResult(@PathVariable UUID orderId, @RequestBody LabResultRequest body,
            @AuthenticationPrincipal AuthenticatedStaff actor) {
        var order = lab.enterResult(orderId, body.value(), body.unit(), body.note(), actor);
        return LabResultResponse.from(order.id(), order.result());
    }

    @GetMapping("/lab-orders/{orderId}/results")
    LabResultResponse result(@PathVariable UUID orderId, @AuthenticationPrincipal AuthenticatedStaff actor) {
        var order = lab.result(orderId, actor);
        return LabResultResponse.from(order.id(), order.result());
    }
}
