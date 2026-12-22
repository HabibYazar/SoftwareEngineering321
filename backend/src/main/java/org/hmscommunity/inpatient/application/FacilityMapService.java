package org.hmscommunity.inpatient.application;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;
import java.util.function.Function;
import java.util.stream.Collectors;
import org.hmscommunity.common.web.ConcurrentUpdateException;
import org.hmscommunity.common.web.FieldViolation;
import org.hmscommunity.common.web.RequestValidationException;
import org.hmscommunity.inpatient.application.FacilityMap.BedDetails;
import org.hmscommunity.inpatient.application.FacilityMap.BedState;
import org.hmscommunity.inpatient.application.FacilityMap.Building;
import org.hmscommunity.inpatient.application.FacilityMap.Changes;
import org.hmscommunity.inpatient.application.FacilityMap.Element;
import org.hmscommunity.inpatient.application.FacilityMap.ElementInput;
import org.hmscommunity.inpatient.application.FacilityMap.ElementType;
import org.hmscommunity.inpatient.application.FacilityMap.Floor;
import org.hmscommunity.inpatient.application.FacilityMapLayout.PlacedElement;
import org.hmscommunity.inpatient.application.FacilityMapLayout.References;
import org.hmscommunity.inpatient.domain.BedStatus;
import org.hmscommunity.security.AuthenticatedStaff;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Hastane haritası: katlar, yerleşim ve yatak ayrıntısı.
 *
 * <p>Bir katın yerleşimi bütün olarak ve tek işlemde kaydedilir. İki kişi aynı katı düzenlerse ikinci kayıt
 * {@code CONCURRENT_UPDATE} (409) alır; hiçbir değişiklik sessizce ezilmez.
 */
@Service
@Transactional
public class FacilityMapService {

    static final int MAX_NAME = 80;

    private final FacilityMapRepository facility;
    private final WardRepository wards;

    public FacilityMapService(FacilityMapRepository facility, WardRepository wards) {
        this.facility = facility;
        this.wards = wards;
    }

    @Transactional(readOnly = true)
    public List<Building> buildings() {
        return facility.buildings();
    }

    public Building createBuilding(String name, AuthenticatedStaff actor) {
        String buildingName = buildingName(name, null);
        return facility.building(facility.createBuilding(buildingName, actor)).orElseThrow(InpatientProblems::buildingNotFound);
    }

    public Building renameBuilding(UUID buildingId, String name, Long version, AuthenticatedStaff actor) {
        facility.building(buildingId).orElseThrow(InpatientProblems::buildingNotFound);
        requireVersion(version);
        String buildingName = buildingName(name, buildingId);
        if (!facility.renameBuilding(buildingId, buildingName, version, actor)) {
            throw new ConcurrentUpdateException();
        }
        return facility.building(buildingId).orElseThrow(InpatientProblems::buildingNotFound);
    }

    /** Bütün binaların yeni sırası; liste var olan binaların tamamını tam bir kez içermelidir. */
    public List<Building> reorderBuildings(List<UUID> buildingIds, AuthenticatedStaff actor) {
        Set<UUID> known = facility.buildings().stream().map(Building::id).collect(Collectors.toSet());
        if (buildingIds == null || buildingIds.size() != known.size() || !new HashSet<>(buildingIds).equals(known)) {
            throw new RequestValidationException(List.of(new FieldViolation("buildingIds", "Mismatch",
                "must list every building exactly once")));
        }
        facility.reorderBuildings(buildingIds, actor);
        return facility.buildings();
    }

    /** Yalnızca katı olmayan bina silinir. */
    public void deleteBuilding(UUID buildingId, AuthenticatedStaff actor) {
        Building building = facility.building(buildingId).orElseThrow(InpatientProblems::buildingNotFound);
        if (building.floorCount() > 0) {
            throw InpatientProblems.buildingNotEmpty();
        }
        facility.deleteBuilding(buildingId, actor);
    }

    @Transactional(readOnly = true)
    public List<Floor> floors() {
        return facility.floors();
    }

    /**
     * @param buildingId var olan bina
     * @param building {@code buildingId} verilmemişse bina adı: yoksa oluşturulur (önceki API ile uyumluluk)
     */
    public Floor createFloor(UUID buildingId, String building, String name, Integer level, AuthenticatedStaff actor) {
        UUID target = resolveBuilding(buildingId, building, actor);
        FloorInput input = validated(target, name, level, null);
        return facility.floor(facility.createFloor(target, input.name(), input.level(), 64, 36, actor))
            .orElseThrow(InpatientProblems::floorNotFound);
    }

    public Floor updateFloor(UUID floorId, UUID buildingId, String building, String name, Integer level, Long version,
            AuthenticatedStaff actor) {
        Floor current = facility.floor(floorId).orElseThrow(InpatientProblems::floorNotFound);
        requireVersion(version);
        UUID target = buildingId == null && (building == null || building.isBlank()) ? current.buildingId()
            : resolveBuilding(buildingId, building, actor);
        FloorInput input = validated(target, name, level, floorId);
        if (!facility.updateFloor(floorId, target, input.name(), input.level(), version, actor)) {
            throw new ConcurrentUpdateException();
        }
        return facility.floor(floorId).orElseThrow(InpatientProblems::floorNotFound);
    }

    /**
     * Katın yerleşimini başlangıç şablonu olarak yeni bir kata kopyalar. Bölgeler, alanlar ve odalar (yeni oda kayıtlarıyla)
     * kopyalanır; yataklar kopyalanmaz, çünkü bir yatak hastanede yalnızca bir yerde bulunur.
     */
    public FacilityMap duplicateFloor(UUID sourceFloorId, UUID buildingId, String name, Integer level, AuthenticatedStaff actor) {
        Floor source = facility.floor(sourceFloorId).orElseThrow(InpatientProblems::floorNotFound);
        UUID target = buildingId == null ? source.buildingId() : resolveBuilding(buildingId, null, actor);
        FloorInput input = validated(target, name, level, null);
        UUID copy = facility.createFloor(target, input.name(), input.level(), source.gridWidth(), source.gridHeight(), actor);
        List<ElementInput> elements = facility.elements(sourceFloorId).stream()
            .filter(element -> element.type() != ElementType.BED)
            .map(element -> new ElementInput(UUID.randomUUID(), element.type(), element.shape(),
                element.type() == ElementType.ZONE ? storedLabel(element) : element.label(), element.category(), element.color(), element.wardId(), element.departmentId(), null, element.x(), element.y(),
                element.width(), element.height(), element.points(), 0))
            .toList();
        List<FieldViolation> violations = new ArrayList<>();
        Set<UUID> none = Set.of();
        References references = new References(facility.existingWards(ids(elements, ElementInput::wardId)),
            facility.existingDepartments(ids(elements, ElementInput::departmentId)), Map.of(), none, none);
        List<PlacedElement> placed = FacilityMapLayout.place(elements, source.gridWidth(), source.gridHeight(), references, violations);
        throwIfAny(violations);
        facility.replaceLayout(copy, source.gridWidth(), source.gridHeight(), placed, actor);
        return map(copy, false);
    }

    /** Yalnızca haritası boş kat silinir; dolu katın önce öğeleri kaldırılmalıdır. */
    public void deleteFloor(UUID floorId, AuthenticatedStaff actor) {
        Floor floor = facility.lockFloor(floorId).orElseThrow(InpatientProblems::floorNotFound);
        if (floor.elementCount() > 0) {
            throw InpatientProblems.floorNotEmpty();
        }
        facility.deleteFloor(floorId, actor);
    }

    /** @param cleaningOnly yalnızca temizlik yetkisi: temizlik beklemeyen yatakların durumu gizlenir */
    @Transactional(readOnly = true)
    public FacilityMap map(UUID floorId, boolean cleaningOnly) {
        Floor floor = facility.floor(floorId).orElseThrow(InpatientProblems::floorNotFound);
        List<Element> elements = facility.elements(floorId);
        return new FacilityMap(floor, cleaningOnly ? elements.stream().map(FacilityMapService::cleaningView).toList() : elements);
    }

    public FacilityMap save(UUID floorId, Changes changes, AuthenticatedStaff actor) {
        requireVersion(changes.version());
        Floor floor = facility.lockFloor(floorId).orElseThrow(InpatientProblems::floorNotFound);
        if (floor.version() != changes.version()) {
            throw new ConcurrentUpdateException();
        }
        List<FieldViolation> violations = new ArrayList<>();
        int width = changes.gridWidth() == null ? floor.gridWidth() : changes.gridWidth();
        int height = changes.gridHeight() == null ? floor.gridHeight() : changes.gridHeight();
        requireRange("gridWidth", width, FacilityMapLayout.MIN_GRID_WIDTH, FacilityMapLayout.MAX_GRID_WIDTH, violations);
        requireRange("gridHeight", height, FacilityMapLayout.MIN_GRID_HEIGHT, FacilityMapLayout.MAX_GRID_HEIGHT, violations);
        List<ElementInput> elements = changes.elements();
        if (elements == null) {
            violations.add(new FieldViolation("elements", "NotNull", "must not be null"));
        } else if (elements.size() > FacilityMapLayout.MAX_ELEMENTS) {
            violations.add(new FieldViolation("elements", "Size", "must contain at most " + FacilityMapLayout.MAX_ELEMENTS + " elements"));
        }
        throwIfAny(violations);

        Set<UUID> beds = ids(elements, ElementInput::bedId);
        References references = new References(facility.existingWards(ids(elements, ElementInput::wardId)),
            facility.existingDepartments(ids(elements, ElementInput::departmentId)), facility.wardsOfBeds(beds),
            facility.bedsOnOtherFloors(floorId, beds), facility.roomsOnOtherFloors(floorId, ids(elements, ElementInput::id)));
        List<PlacedElement> placed = FacilityMapLayout.place(elements, width, height, references, violations);
        throwIfAny(violations);
        facility.replaceLayout(floorId, width, height, placed, actor);
        return map(floorId, false);
    }

    /** @param admissionVisible yatışları görme izni; yoksa yatan hasta bilgisi dönmez */
    @Transactional(readOnly = true)
    public BedDetails bed(UUID bedId, boolean admissionVisible) {
        BedDetails bed = facility.bed(bedId).orElseThrow(InpatientProblems::bedNotFound);
        return new BedDetails(bed.id(), bed.label(), bed.wardId(), bed.wardName(), bed.department(), bed.roomId(), bed.roomNumber(),
            bed.floorName(), bed.building(), bed.status(), bed.statusReason(), bed.statusChangedAt(), bed.lastCleanedAt(),
            bed.lastMaintenanceAt(), bed.version(), admissionVisible, admissionVisible ? bed.admission() : null);
    }

    /** Servisi bir bölüme bağlar veya bağı kaldırır ({@code null}). */
    public void assignWardDepartment(UUID wardId, UUID departmentId, AuthenticatedStaff actor) {
        wards.findWard(wardId).orElseThrow(InpatientProblems::wardNotFound);
        if (departmentId != null && facility.existingDepartments(Set.of(departmentId)).isEmpty()) {
            throw new RequestValidationException(List.of(new FieldViolation("departmentId", "NotFound", "must be an active department")));
        }
        facility.assignWardDepartment(wardId, departmentId, actor);
    }

    private static Element cleaningView(Element element) {
        BedState bed = element.bed() == null ? null
            : element.bed().status() == BedStatus.CLEANING ? element.bed() : new BedState(null, null, null);
        return new Element(element.id(), element.type(), element.shape(), element.label(), element.category(), element.color(),
            element.wardId(), element.wardName(), element.departmentId(), element.departmentName(), element.roomId(), element.bedId(),
            element.x(), element.y(), element.width(), element.height(), element.points(), element.rotation(), bed, null);
    }

    private static Set<UUID> ids(List<ElementInput> elements, Function<ElementInput, UUID> id) {
        return elements.stream().filter(Objects::nonNull).map(id).filter(Objects::nonNull).collect(Collectors.toSet());
    }

    /**
     * Bağlı servis veya bölümün adını gösteren bölgede okunan etiket, saklanan etiket değildir; kopyada boş bırakılır ki ad
     * değişince kopya da güncel adı göstersin.
     */
    private static String storedLabel(Element element) {
        String linked = element.wardId() != null ? element.wardName() : element.departmentName();
        return element.label() != null && element.label().equals(linked) ? null : element.label();
    }

    private UUID resolveBuilding(UUID buildingId, String building, AuthenticatedStaff actor) {
        if (buildingId != null) {
            return facility.building(buildingId).map(Building::id).orElseThrow(() -> new RequestValidationException(
                List.of(new FieldViolation("buildingId", "NotFound", "does not exist"))));
        }
        List<FieldViolation> violations = new ArrayList<>();
        String name = text("building", building, violations);
        throwIfAny(violations);
        return facility.buildingNamed(name).map(Building::id).orElseGet(() -> facility.createBuilding(name, actor));
    }

    private String buildingName(String name, UUID exceptBuildingId) {
        List<FieldViolation> violations = new ArrayList<>();
        String text = text("name", name, violations);
        if (violations.isEmpty() && facility.buildingNameTaken(text, exceptBuildingId)) {
            violations.add(new FieldViolation("name", "Unique", "another building already has this name"));
        }
        throwIfAny(violations);
        return text;
    }

    private record FloorInput(String name, int level) {
    }

    private FloorInput validated(UUID buildingId, String name, Integer level, UUID exceptFloorId) {
        List<FieldViolation> violations = new ArrayList<>();
        String floorName = text("name", name, violations);
        if (level == null) {
            violations.add(new FieldViolation("level", "NotNull", "must not be null"));
        } else {
            requireRange("level", level, -10, 100, violations);
            if (violations.isEmpty() && facility.floorLevelTaken(buildingId, level, exceptFloorId)) {
                violations.add(new FieldViolation("level", "Unique", "this building already has a floor on this level"));
            }
        }
        throwIfAny(violations);
        return new FloorInput(floorName, level);
    }

    private static void requireRange(String field, int value, int minimum, int maximum, List<FieldViolation> violations) {
        if (value < minimum || value > maximum) {
            violations.add(new FieldViolation(field, "Range", "must be between " + minimum + " and " + maximum));
        }
    }

    private static String text(String field, String value, List<FieldViolation> violations) {
        String text = value == null ? "" : value.strip().replaceAll("\\s+", " ");
        if (text.isEmpty()) {
            violations.add(new FieldViolation(field, "NotBlank", "must not be blank"));
        } else if (text.length() > MAX_NAME) {
            violations.add(new FieldViolation(field, "Size", "size must be between 1 and " + MAX_NAME));
        }
        if (text.chars().anyMatch(Character::isISOControl)) {
            violations.add(new FieldViolation(field, "Pattern", "must not contain control characters"));
        }
        return text;
    }

    private static void requireVersion(Long version) {
        if (version == null) {
            throw new RequestValidationException(List.of(new FieldViolation("version", "NotNull", "must not be null")));
        }
    }

    private static void throwIfAny(List<FieldViolation> violations) {
        if (!violations.isEmpty()) {
            throw new RequestValidationException(violations);
        }
    }
}
