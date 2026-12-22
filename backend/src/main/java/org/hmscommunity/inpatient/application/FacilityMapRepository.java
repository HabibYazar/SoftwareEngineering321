package org.hmscommunity.inpatient.application;

import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import org.hmscommunity.inpatient.application.FacilityMap.BedDetails;
import org.hmscommunity.inpatient.application.FacilityMap.Building;
import org.hmscommunity.inpatient.application.FacilityMap.Element;
import org.hmscommunity.inpatient.application.FacilityMap.Floor;
import org.hmscommunity.inpatient.application.FacilityMapLayout.PlacedElement;
import org.hmscommunity.security.AuthenticatedStaff;

/** Hastane haritası için port (V22, V26). Yazma yetkisi ({@code WARD_MANAGE}) ve denetim kaydı veritabanı tetikleyicilerindedir. */
public interface FacilityMapRepository {

    List<Building> buildings();

    Optional<Building> building(UUID buildingId);

    Optional<Building> buildingNamed(String name);

    boolean buildingNameTaken(String name, UUID exceptBuildingId);

    UUID createBuilding(String name, AuthenticatedStaff actor);

    /** İyimser kilitle günceller; sürüm eşleşmezse {@code false}. */
    boolean renameBuilding(UUID buildingId, String name, long version, AuthenticatedStaff actor);

    /** Verilen sırayı yazar; listede olmayan binalar sona kalır. */
    void reorderBuildings(List<UUID> buildingIds, AuthenticatedStaff actor);

    void deleteBuilding(UUID buildingId, AuthenticatedStaff actor);

    List<Floor> floors();

    Optional<Floor> floor(UUID floorId);

    /** Katı satır kilidiyle okur; aynı katı kaydeden ikinci işlem bekler ve yeni sürümü görür. */
    Optional<Floor> lockFloor(UUID floorId);

    boolean floorLevelTaken(UUID buildingId, int level, UUID exceptFloorId);

    UUID createFloor(UUID buildingId, String name, int level, int gridWidth, int gridHeight, AuthenticatedStaff actor);

    /** İyimser kilitle günceller; sürüm eşleşmezse {@code false}. */
    boolean updateFloor(UUID floorId, UUID buildingId, String name, int level, long version, AuthenticatedStaff actor);

    void deleteFloor(UUID floorId, AuthenticatedStaff actor);

    List<Element> elements(UUID floorId);

    Set<UUID> existingWards(Set<UUID> ids);

    Set<UUID> existingDepartments(Set<UUID> ids);

    /** Var olan yatakların servisleri. */
    Map<UUID, UUID> wardsOfBeds(Set<UUID> bedIds);

    /** Bu yataklardan başka bir kata yerleştirilmiş olanlar. */
    Set<UUID> bedsOnOtherFloors(UUID floorId, Set<UUID> bedIds);

    /** Bu kimliklerden başka bir katın odası olanlar. */
    Set<UUID> roomsOnOtherFloors(UUID floorId, Set<UUID> roomIds);

    /** Katın odalarını, öğelerini ve yatakların oda bağını yeni yerleşimle değiştirir; sürümü artırır. */
    void replaceLayout(UUID floorId, int gridWidth, int gridHeight, List<PlacedElement> elements, AuthenticatedStaff actor);

    Optional<BedDetails> bed(UUID bedId);

    void assignWardDepartment(UUID wardId, UUID departmentId, AuthenticatedStaff actor);
}
