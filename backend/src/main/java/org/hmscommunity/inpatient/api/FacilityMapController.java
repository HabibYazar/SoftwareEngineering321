package org.hmscommunity.inpatient.api;

import java.util.List;
import java.util.UUID;
import org.hmscommunity.inpatient.application.FacilityMap;
import org.hmscommunity.inpatient.application.FacilityMap.BedDetails;
import org.hmscommunity.inpatient.application.FacilityMap.Building;
import org.hmscommunity.inpatient.application.FacilityMap.Changes;
import org.hmscommunity.inpatient.application.FacilityMap.Floor;
import org.hmscommunity.inpatient.application.FacilityMapService;
import org.hmscommunity.security.AuthenticatedStaff;
import org.hmscommunity.security.authentication.StaffAuthenticationToken;
import org.hmscommunity.security.authorization.Permission;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/**
 * Etkileşimli hastane haritası. Okuma servis doluluğu, servis yönetimi veya temizlik izniyle; düzenleme yalnızca
 * {@code WARD_MANAGE} ile yapılır (güvenlik zinciri ve veritabanı tetikleyicileri).
 */
@RestController
class FacilityMapController {

    private final FacilityMapService facility;

    FacilityMapController(FacilityMapService facility) {
        this.facility = facility;
    }

    @GetMapping("/api/v1/facility/buildings")
    List<Building> buildings() {
        return facility.buildings();
    }

    @PostMapping("/api/v1/facility/buildings")
    @ResponseStatus(HttpStatus.CREATED)
    Building createBuilding(@RequestBody NewBuilding input, @AuthenticationPrincipal AuthenticatedStaff actor) {
        return facility.createBuilding(input.name(), actor);
    }

    @PutMapping("/api/v1/facility/buildings/order")
    List<Building> reorderBuildings(@RequestBody BuildingOrder input, @AuthenticationPrincipal AuthenticatedStaff actor) {
        return facility.reorderBuildings(input.buildingIds(), actor);
    }

    @PutMapping("/api/v1/facility/buildings/{buildingId}")
    Building renameBuilding(@PathVariable UUID buildingId, @RequestBody BuildingChanges input,
            @AuthenticationPrincipal AuthenticatedStaff actor) {
        return facility.renameBuilding(buildingId, input.name(), input.version(), actor);
    }

    @DeleteMapping("/api/v1/facility/buildings/{buildingId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void deleteBuilding(@PathVariable UUID buildingId, @AuthenticationPrincipal AuthenticatedStaff actor) {
        facility.deleteBuilding(buildingId, actor);
    }

    @GetMapping("/api/v1/facility/floors")
    List<Floor> floors() {
        return facility.floors();
    }

    @PostMapping("/api/v1/facility/floors")
    @ResponseStatus(HttpStatus.CREATED)
    Floor createFloor(@RequestBody NewFloor input, @AuthenticationPrincipal AuthenticatedStaff actor) {
        return facility.createFloor(input.buildingId(), input.building(), input.name(), input.level(), actor);
    }

    @PutMapping("/api/v1/facility/floors/{floorId}")
    Floor updateFloor(@PathVariable UUID floorId, @RequestBody FloorChanges input, @AuthenticationPrincipal AuthenticatedStaff actor) {
        return facility.updateFloor(floorId, input.buildingId(), input.building(), input.name(), input.level(), input.version(), actor);
    }

    /** Katın yerleşimini (yataklar hariç) yeni bir kata kopyalar. */
    @PostMapping("/api/v1/facility/floors/{floorId}/duplicate")
    @ResponseStatus(HttpStatus.CREATED)
    FacilityMap duplicateFloor(@PathVariable UUID floorId, @RequestBody FloorCopy input, @AuthenticationPrincipal AuthenticatedStaff actor) {
        return facility.duplicateFloor(floorId, input.buildingId(), input.name(), input.level(), actor);
    }

    @DeleteMapping("/api/v1/facility/floors/{floorId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void deleteFloor(@PathVariable UUID floorId, @AuthenticationPrincipal AuthenticatedStaff actor) {
        facility.deleteFloor(floorId, actor);
    }

    @GetMapping("/api/v1/facility/floors/{floorId}/map")
    FacilityMap map(@PathVariable UUID floorId, StaffAuthenticationToken authentication) {
        boolean seesOccupancy = has(authentication, Permission.WARD_OCCUPANCY_VIEW) || has(authentication, Permission.WARD_MANAGE);
        return facility.map(floorId, !seesOccupancy);
    }

    @PutMapping("/api/v1/facility/floors/{floorId}/map")
    FacilityMap saveMap(@PathVariable UUID floorId, @RequestBody Changes input, @AuthenticationPrincipal AuthenticatedStaff actor) {
        return facility.save(floorId, input, actor);
    }

    /** Yatan hasta yalnızca {@code ADMISSION_VIEW} izni olan personele döner. */
    @GetMapping("/api/v1/beds/{bedId}")
    BedDetails bed(@PathVariable UUID bedId, StaffAuthenticationToken authentication) {
        return facility.bed(bedId, has(authentication, Permission.ADMISSION_VIEW));
    }

    @PutMapping("/api/v1/wards/{wardId}/department")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void assignDepartment(@PathVariable UUID wardId, @RequestBody WardDepartment input, @AuthenticationPrincipal AuthenticatedStaff actor) {
        facility.assignWardDepartment(wardId, input.departmentId(), actor);
    }

    private static boolean has(StaffAuthenticationToken authentication, Permission permission) {
        return authentication.getAuthorities().contains(new SimpleGrantedAuthority(permission.authority()));
    }

    /** OpenAPI {@code NewBuilding}. */
    record NewBuilding(String name) {
    }

    /** OpenAPI {@code BuildingChanges}. */
    record BuildingChanges(String name, Long version) {
    }

    /** OpenAPI {@code BuildingOrder}. */
    record BuildingOrder(List<UUID> buildingIds) {
    }

    /** OpenAPI {@code NewFloor}: {@code buildingId}, ya da (eski istemciler için) bina adı. */
    record NewFloor(UUID buildingId, String building, String name, Integer level) {
    }

    /** OpenAPI {@code FloorChanges}. */
    record FloorChanges(UUID buildingId, String building, String name, Integer level, Long version) {
    }

    /** OpenAPI {@code FloorCopy}; bina verilmezse kaynak katın binası. */
    record FloorCopy(UUID buildingId, String name, Integer level) {
    }

    /** OpenAPI {@code WardDepartment}; {@code null} bağı kaldırır. */
    record WardDepartment(UUID departmentId) {
    }
}
