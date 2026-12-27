package org.hmscommunity.inpatient.api;

import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;
import org.hmscommunity.inpatient.application.WardAdministrationService;
import org.hmscommunity.inpatient.application.WardRepository.BedInfo;
import org.hmscommunity.inpatient.application.WardRepository.CleaningItem;
import org.hmscommunity.inpatient.application.WardRepository.MaintenanceItem;
import org.hmscommunity.inpatient.application.WardRepository.StaffChoice;
import org.hmscommunity.inpatient.application.WardRepository.WardInfo;
import org.hmscommunity.inpatient.domain.BedStatus;
import org.hmscommunity.security.AuthenticatedStaff;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/**
 * US-24 (#315): servis ve yatak yönetimi ({@code WARD_MANAGE}), yatak durumu ({@code BED_STATUS_MANAGE}; temizlik
 * personeli {@code BED_CLEANING_COMPLETE} ile yalnızca temizlenen yatağı müsait yapar) ve temizlik listesi.
 */
@RestController
class WardAdministrationController {

    private final WardAdministrationService wards;

    WardAdministrationController(WardAdministrationService wards) {
        this.wards = wards;
    }

    @PostMapping("/api/v1/wards")
    @ResponseStatus(HttpStatus.CREATED)
    WardInfo createWard(@RequestBody WardInput input, @AuthenticationPrincipal AuthenticatedStaff actor) {
        return wards.createWard(input.name(), actor);
    }

    @PutMapping("/api/v1/wards/{wardId}")
    WardInfo updateWard(@PathVariable UUID wardId, @RequestBody WardChanges input,
            @AuthenticationPrincipal AuthenticatedStaff actor) {
        return wards.updateWard(wardId, input.name(), input.active(), actor);
    }

    @PostMapping("/api/v1/wards/{wardId}/beds")
    @ResponseStatus(HttpStatus.CREATED)
    BedView createBed(@PathVariable UUID wardId, @RequestBody NewBed input, @AuthenticationPrincipal AuthenticatedStaff actor) {
        return BedView.from(wards.createBed(wardId, input.label(), input.status(), input.statusReason(), actor));
    }

    @PutMapping("/api/v1/beds/{bedId}")
    BedView updateBed(@PathVariable UUID bedId, @RequestBody BedChanges input, @AuthenticationPrincipal AuthenticatedStaff actor) {
        return BedView.from(wards.updateBed(bedId, input.wardId(), input.label(), input.version(), actor));
    }

    @DeleteMapping("/api/v1/beds/{bedId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void deleteBed(@PathVariable UUID bedId, @AuthenticationPrincipal AuthenticatedStaff actor) {
        wards.deleteBed(bedId, actor);
    }

    @PutMapping("/api/v1/beds/{bedId}/status")
    BedView changeStatus(@PathVariable UUID bedId, @RequestBody StatusChange input,
            @AuthenticationPrincipal AuthenticatedStaff actor) {
        return BedView.from(wards.changeStatus(bedId, input.status(), input.statusReason(), input.maintenanceResponsibleId(),
            input.maintenanceDueOn(), actor));
    }

    /** US-24 (#361): out-of-service beds with responsible person and expected end date; overdue ones are marked. */
    @GetMapping("/api/v1/beds/maintenance")
    List<MaintenanceView> maintenanceWorklist() {
        LocalDate today = wards.today();
        return wards.maintenanceWorklist().stream().map(item -> MaintenanceView.from(item, today)).toList();
    }

    /** US-24 (#361): names and roles of the staff members who can be made responsible for a repair. */
    @GetMapping("/api/v1/beds/maintenance/staff")
    List<StaffChoice> maintenanceStaff() {
        return wards.maintenanceStaff();
    }

    @GetMapping("/api/v1/beds/cleaning")
    List<CleaningItem> cleaningWorklist() {
        return wards.cleaningWorklist();
    }

    /** OpenAPI {@code NewWard}. */
    record WardInput(String name) {
    }

    /** OpenAPI {@code WardChanges}: {@code active=false} servisi kapatır. */
    record WardChanges(String name, Boolean active) {
    }

    /** OpenAPI {@code NewBed}: durum verilmezse AVAILABLE. */
    record NewBed(String label, BedStatus status, String statusReason) {
    }

    /** OpenAPI {@code BedChanges}. */
    record BedChanges(String label, UUID wardId, Long version) {
    }

    /** OpenAPI {@code BedStatusChange}; the maintenance fields only with OUT_OF_SERVICE (#361). */
    record StatusChange(BedStatus status, String statusReason, UUID maintenanceResponsibleId, LocalDate maintenanceDueOn) {
    }

    /** OpenAPI {@code Bed}. */
    record BedView(UUID id, UUID wardId, String label, boolean occupied, BedStatus status, String statusReason,
            Instant statusChangedAt, long version, UUID maintenanceResponsibleId, LocalDate maintenanceDueOn) {
        static BedView from(BedInfo bed) {
            return new BedView(bed.id(), bed.wardId(), bed.label(), bed.status() == BedStatus.OCCUPIED, bed.status(),
                bed.statusReason(), bed.statusChangedAt(), bed.version(), bed.maintenanceResponsibleId(), bed.maintenanceDueOn());
        }
    }

    /** OpenAPI {@code MaintenanceItem} (#361). */
    record MaintenanceView(UUID bedId, String label, UUID wardId, String wardName, String statusReason, Instant since,
            UUID responsibleId, String responsibleName, String responsibleRole, LocalDate dueOn, boolean overdue) {
        static MaintenanceView from(MaintenanceItem item, LocalDate today) {
            return new MaintenanceView(item.bedId(), item.label(), item.wardId(), item.wardName(), item.statusReason(),
                item.since(), item.responsibleId(), item.responsibleName(), item.responsibleRole(), item.dueOn(),
                item.dueOn() != null && item.dueOn().isBefore(today));
        }
    }
}
