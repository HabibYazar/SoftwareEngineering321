package org.hmscommunity.inpatient.api;

import com.fasterxml.jackson.annotation.JsonInclude;
import java.util.List;
import java.util.UUID;
import org.hmscommunity.inpatient.application.AdmissionRepository.Admission;
import org.hmscommunity.inpatient.application.AdmissionService;
import org.hmscommunity.inpatient.application.AdmissionService.PatientMatch;
import org.hmscommunity.security.AuthenticatedStaff;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/** US-23 (#299): yatış, taburcu, açık yatış listesi ve yatış formu için hasta araması. */
@RestController
class AdmissionController {

    private final AdmissionService admissions;

    AdmissionController(AdmissionService admissions) {
        this.admissions = admissions;
    }

    @GetMapping("/api/v1/admissions")
    List<AdmissionView> list(@AuthenticationPrincipal AuthenticatedStaff actor) {
        return admissions.openAdmissions(actor).stream().map(AdmissionView::from).toList();
    }

    @PostMapping("/api/v1/admissions")
    @ResponseStatus(HttpStatus.CREATED)
    AdmissionView admit(@RequestBody NewAdmission input, @AuthenticationPrincipal AuthenticatedStaff actor) {
        return AdmissionView.from(admissions.admit(input.patientId(), input.bedId(), actor));
    }

    @PostMapping("/api/v1/admissions/{admissionId}/discharge")
    AdmissionView discharge(@PathVariable UUID admissionId, @AuthenticationPrincipal AuthenticatedStaff actor) {
        return AdmissionView.from(admissions.discharge(admissionId, actor));
    }

    @GetMapping("/api/v1/admissions/patient-lookup")
    List<PatientMatch> lookup(@RequestParam(required = false) String query, @AuthenticationPrincipal AuthenticatedStaff actor) {
        return admissions.lookup(query, actor);
    }

    /** OpenAPI {@code NewAdmission}. */
    record NewAdmission(UUID patientId, UUID bedId) {
    }

    /** OpenAPI {@code Admission}. */
    @JsonInclude(JsonInclude.Include.NON_NULL)
    record AdmissionView(UUID id, UUID patientId, String patientName, UUID wardId, String wardName, UUID bedId,
            String bedLabel, java.time.Instant admittedAt, String admittedBy, java.time.Instant dischargedAt,
            String dischargedBy) {
        static AdmissionView from(Admission a) {
            return new AdmissionView(a.id(), a.patientId(), a.patientName(), a.wardId(), a.wardName(), a.bedId(),
                a.bedLabel(), a.admittedAt(), a.admittedBy(), a.dischargedAt(), a.dischargedBy());
        }
    }
}
