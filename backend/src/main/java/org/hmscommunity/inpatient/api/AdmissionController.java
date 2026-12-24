package org.hmscommunity.inpatient.api;

import com.fasterxml.jackson.annotation.JsonInclude;
import java.util.List;
import java.util.UUID;
import org.hmscommunity.inpatient.application.AdmissionRepository.Admission;
import org.hmscommunity.inpatient.application.AdmissionRepository.PhysicianChoice;
import org.hmscommunity.inpatient.application.AdmissionService;
import org.hmscommunity.inpatient.application.AdmissionService.PatientMatch;
import org.hmscommunity.security.AuthenticatedStaff;
import org.hmscommunity.security.authorization.Permission;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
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
    List<AdmissionView> list(@AuthenticationPrincipal AuthenticatedStaff actor, Authentication authentication) {
        boolean clinical = mayManage(authentication);
        return admissions.openAdmissions(actor).stream().map(a -> AdmissionView.from(a, clinical)).toList();
    }

    @PostMapping("/api/v1/admissions")
    @ResponseStatus(HttpStatus.CREATED)
    AdmissionView admit(@RequestBody NewAdmission input, @AuthenticationPrincipal AuthenticatedStaff actor) {
        return AdmissionView.from(admissions.admit(input.patientId(), input.bedId(), input.reason(),
            input.responsiblePhysicianId(), actor), true);
    }

    /** #361: yatış nedeni ve sorumlu hekim yatış sürerken değiştirilir. */
    @PutMapping("/api/v1/admissions/{admissionId}")
    AdmissionView update(@PathVariable UUID admissionId, @RequestBody AdmissionDetails input,
            @AuthenticationPrincipal AuthenticatedStaff actor) {
        return AdmissionView.from(admissions.updateDetails(admissionId, input.reason(), input.responsiblePhysicianId(), actor), true);
    }

    @PostMapping("/api/v1/admissions/{admissionId}/discharge")
    AdmissionView discharge(@PathVariable UUID admissionId, @RequestBody(required = false) Discharge input,
            @AuthenticationPrincipal AuthenticatedStaff actor) {
        return AdmissionView.from(admissions.discharge(admissionId, input == null ? null : input.dischargeSummary(), actor), true);
    }

    /** #361: sorumlu hekim seçimi için hesabı açık hekimler (Hekim ve Doktor). */
    @GetMapping("/api/v1/admissions/physicians")
    List<PhysicianChoice> physicians() {
        return admissions.physicians();
    }

    @GetMapping("/api/v1/admissions/patient-lookup")
    List<PatientMatch> lookup(@RequestParam(required = false) String query, @AuthenticationPrincipal AuthenticatedStaff actor) {
        return admissions.lookup(query, actor);
    }

    /** Neden ve taburcu özeti klinik metindir: yalnızca ADMISSION_MANAGE yetkisiyle döner (FR-23.11). */
    private static boolean mayManage(Authentication authentication) {
        return authentication != null && authentication.getAuthorities()
            .contains(new SimpleGrantedAuthority(Permission.ADMISSION_MANAGE.authority()));
    }

    /** OpenAPI {@code NewAdmission}. */
    record NewAdmission(UUID patientId, UUID bedId, String reason, UUID responsiblePhysicianId) {
    }

    /** OpenAPI {@code AdmissionDetails}. */
    record AdmissionDetails(String reason, UUID responsiblePhysicianId) {
    }

    /** OpenAPI {@code Discharge}. */
    record Discharge(String dischargeSummary) {
    }

    /** OpenAPI {@code Admission}. */
    @JsonInclude(JsonInclude.Include.NON_NULL)
    record AdmissionView(UUID id, UUID patientId, String patientName, UUID wardId, String wardName, UUID bedId,
            String bedLabel, java.time.Instant admittedAt, String admittedBy, java.time.Instant dischargedAt,
            String dischargedBy, UUID responsiblePhysicianId, String responsiblePhysicianName, String reason,
            String dischargeSummary) {
        static AdmissionView from(Admission a, boolean clinical) {
            return new AdmissionView(a.id(), a.patientId(), a.patientName(), a.wardId(), a.wardName(), a.bedId(),
                a.bedLabel(), a.admittedAt(), a.admittedBy(), a.dischargedAt(), a.dischargedBy(),
                a.responsiblePhysicianId(), a.responsiblePhysicianName(), clinical ? a.reason() : null,
                clinical ? a.dischargeSummary() : null);
        }
    }
}
