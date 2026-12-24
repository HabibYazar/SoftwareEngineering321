package org.hmscommunity.inpatient;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import org.hmscommunity.common.web.ApiException;
import org.hmscommunity.common.web.ConcurrentUpdateException;
import org.hmscommunity.common.web.FieldViolation;
import org.hmscommunity.common.web.RequestValidationException;
import org.hmscommunity.inpatient.application.WardAdministrationService;
import org.hmscommunity.inpatient.application.WardRepository;
import org.hmscommunity.inpatient.domain.BedStatus;
import org.hmscommunity.security.AuthenticatedStaff;
import org.hmscommunity.security.StaffRole;
import org.junit.jupiter.api.Test;

/** US-24 (#315): servis ve yatak yönetiminin uygulama kuralları; veritabanı kuralları PostgreSQL testlerindedir. */
class WardAdministrationServiceTest {

    private static final AuthenticatedStaff ADMIN =
        new AuthenticatedStaff(UUID.randomUUID(), "test.administrator", StaffRole.ADMINISTRATOR, UUID.randomUUID());

    /** Bellekte servis ve yatak tutan, veritabanı kurallarını içermeyen basit dublör. */
    private static final class Wards implements WardRepository {
        final Map<UUID, WardInfo> wards = new HashMap<>();
        final Map<UUID, BedInfo> beds = new HashMap<>();
        final List<String> statusChanges = new ArrayList<>();

        @Override public Optional<WardInfo> findWard(UUID id) { return Optional.ofNullable(wards.get(id)); }
        @Override public boolean wardNameTaken(String name, UUID except) {
            return wards.values().stream().anyMatch(w -> !w.id().equals(except) && w.name().equalsIgnoreCase(name));
        }
        @Override public UUID createWard(String name, AuthenticatedStaff actor) {
            UUID id = UUID.randomUUID();
            wards.put(id, new WardInfo(id, name, true));
            return id;
        }
        @Override public void updateWard(UUID id, String name, boolean active, AuthenticatedStaff actor) {
            wards.put(id, new WardInfo(id, name, active));
        }
        @Override public Optional<BedInfo> findBed(UUID id) { return Optional.ofNullable(beds.get(id)); }
        @Override public boolean bedLabelTaken(UUID ward, String label, UUID except) {
            return beds.values().stream().anyMatch(b -> b.wardId().equals(ward) && !b.id().equals(except)
                && b.label().equalsIgnoreCase(label));
        }
        @Override public UUID createBed(UUID ward, String label, BedStatus status, String reason, AuthenticatedStaff actor) {
            UUID id = UUID.randomUUID();
            beds.put(id, new BedInfo(id, ward, label, status, reason, Instant.now(), 0));
            return id;
        }
        @Override public boolean updateBed(UUID id, UUID ward, String label, long version, AuthenticatedStaff actor) {
            BedInfo bed = beds.get(id);
            if (bed.version() != version) {
                return false;
            }
            beds.put(id, new BedInfo(id, ward, label, bed.status(), bed.statusReason(), bed.statusChangedAt(), version + 1));
            return true;
        }
        @Override public void deleteBed(UUID id, AuthenticatedStaff actor) { beds.remove(id); }
        @Override public void changeStatus(UUID id, BedStatus status, String reason, UUID responsible, LocalDate dueOn,
                AuthenticatedStaff actor) {
            BedInfo bed = beds.get(id);
            statusChanges.add(status + ":" + reason);
            beds.put(id, new BedInfo(id, bed.wardId(), bed.label(), status, reason, Instant.now(), bed.version() + 1,
                responsible, dueOn));
        }
        @Override public List<CleaningItem> cleaningWorklist() { return List.of(); }
        final java.util.Set<UUID> activeStaff = new java.util.HashSet<>();
        @Override public boolean isAssignableStaff(UUID staffMemberId) { return activeStaff.contains(staffMemberId); }
        @Override public List<MaintenanceItem> maintenanceWorklist() { return List.of(); }
        @Override public List<StaffChoice> maintenanceStaff() { return List.of(); }

        void occupy(UUID id) {
            BedInfo bed = beds.get(id);
            beds.put(id, new BedInfo(id, bed.wardId(), bed.label(), BedStatus.OCCUPIED, null, Instant.now(), bed.version()));
        }
    }

    private final Wards wards = new Wards();
    private final WardAdministrationService service = new WardAdministrationService(wards);

    private static List<String> violations(Runnable call) {
        RequestValidationException[] captured = new RequestValidationException[1];
        assertThatThrownBy(call::run).isInstanceOfSatisfying(RequestValidationException.class, ex -> captured[0] = ex);
        return captured[0].violations().stream().map((FieldViolation v) -> v.field() + " " + v.code()).toList();
    }

    @Test
    void namesAndLabelsAreTrimmedValidatedAndUnique() {
        UUID ward = service.createWard("  Sentetik   Servis ", ADMIN).id();
        assertThat(wards.findWard(ward).orElseThrow().name()).isEqualTo("Sentetik Servis");
        assertThat(violations(() -> service.createWard("sentetik servis", ADMIN))).containsExactly("name Unique");
        assertThat(violations(() -> service.createWard(" ", ADMIN))).containsExactly("name NotBlank");
        assertThat(violations(() -> service.createWard("x".repeat(121), ADMIN))).containsExactly("name Size");
        assertThat(violations(() -> service.updateWard(ward, "Ad", null, ADMIN))).containsExactly("active NotNull");

        service.createBed(ward, " B-1 ", null, null, ADMIN);
        assertThat(violations(() -> service.createBed(ward, "b-1", null, null, ADMIN))).containsExactly("label Unique");
        assertThat(violations(() -> service.createBed(ward, "x".repeat(41), BedStatus.CLEANING, "a\u0000b", ADMIN)))
            .containsExactlyInAnyOrder("label Size", "status NotAllowed", "statusReason Pattern");
        assertThat(violations(() -> service.createBed(ward, "B-2", BedStatus.OUT_OF_SERVICE, " ", ADMIN)))
            .containsExactly("statusReason NotBlank");
        assertThat(service.createBed(ward, "B-2", BedStatus.OUT_OF_SERVICE, "Arıza", ADMIN).statusReason()).isEqualTo("Arıza");
    }

    @Test
    void bedUpdatesNeedTheCurrentVersionAndAnExistingWard() {
        UUID ward = service.createWard("Sentetik", ADMIN).id();
        UUID bed = service.createBed(ward, "B-1", null, null, ADMIN).id();

        assertThat(violations(() -> service.updateBed(bed, null, " ", null, ADMIN)))
            .containsExactly("label NotBlank", "wardId NotNull", "version NotNull");
        assertThatThrownBy(() -> service.updateBed(bed, UUID.randomUUID(), "B-1", 0L, ADMIN))
            .isInstanceOfSatisfying(ApiException.class, ex -> assertThat(ex.code()).isEqualTo("WARD_NOT_FOUND"));
        assertThat(service.updateBed(bed, ward, "B-9", 0L, ADMIN).label()).isEqualTo("B-9");
        assertThatThrownBy(() -> service.updateBed(bed, ward, "B-8", 0L, ADMIN)).isInstanceOf(ConcurrentUpdateException.class);
        assertThatThrownBy(() -> service.updateBed(UUID.randomUUID(), ward, "B-8", 0L, ADMIN))
            .isInstanceOfSatisfying(ApiException.class, ex -> assertThat(ex.code()).isEqualTo("BED_NOT_FOUND"));
    }

    @Test
    void occupiedStatusOnlyComesFromAdmissions() {
        UUID ward = service.createWard("Sentetik", ADMIN).id();
        UUID bed = service.createBed(ward, "B-1", null, null, ADMIN).id();

        assertThatThrownBy(() -> service.changeStatus(bed, BedStatus.OCCUPIED, null, ADMIN))
            .isInstanceOfSatisfying(ApiException.class, ex -> assertThat(ex.code()).isEqualTo("BED_STATUS_CONFLICT"));
        assertThat(violations(() -> service.changeStatus(bed, null, null, ADMIN))).containsExactly("status NotNull");
        assertThat(service.changeStatus(bed, BedStatus.CLEANING, null, ADMIN).status()).isEqualTo(BedStatus.CLEANING);

        wards.occupy(bed);
        assertThatThrownBy(() -> service.changeStatus(bed, BedStatus.AVAILABLE, null, ADMIN))
            .isInstanceOfSatisfying(ApiException.class, ex -> assertThat(ex.code()).isEqualTo("BED_STATUS_CONFLICT"));
        assertThatThrownBy(() -> service.deleteBed(bed, ADMIN))
            .isInstanceOfSatisfying(ApiException.class, ex -> assertThat(ex.code()).isEqualTo("BED_STATUS_CONFLICT"));
        assertThat(wards.statusChanges).containsExactly("CLEANING:null");
    }

    /** #361 (V30): responsible person and expected end date only for an out-of-service bed. */
    @Test
    void theMaintenancePlanBelongsToAnOutOfServiceBedWithAnActiveStaffMemberAndNoPastDate() {
        UUID ward = service.createWard("Sentetik Bakım", ADMIN).id();
        UUID bed = service.createBed(ward, "B-1", null, null, ADMIN).id();
        UUID staff = UUID.randomUUID();
        wards.activeStaff.add(staff);
        LocalDate today = service.today();

        assertThat(violations(() -> service.changeStatus(bed, BedStatus.CLEANING, null, staff, today, ADMIN)))
            .containsExactlyInAnyOrder("maintenanceResponsibleId NotAllowed", "maintenanceDueOn NotAllowed");
        assertThat(violations(() -> service.changeStatus(bed, BedStatus.OUT_OF_SERVICE, "Arıza", UUID.randomUUID(),
            today.minusDays(1), ADMIN))).containsExactlyInAnyOrder("maintenanceResponsibleId NotAllowed", "maintenanceDueOn InPast");

        WardRepository.BedInfo planned = service.changeStatus(bed, BedStatus.OUT_OF_SERVICE, "Arıza", staff, today, ADMIN);
        assertThat(planned.maintenanceResponsibleId()).isEqualTo(staff);
        assertThat(planned.maintenanceDueOn()).isEqualTo(today);
        // Only status and reason, as before #361: the bed stays out of service without a plan.
        assertThat(service.changeStatus(bed, BedStatus.OUT_OF_SERVICE, "Arıza", ADMIN).maintenanceDueOn()).isNull();
    }

    @Test
    void anUnchangedOverdueDateCanBeKeptWhileTheReasonChanges() {
        UUID ward = service.createWard("Sentetik Gecikme", ADMIN).id();
        UUID bed = service.createBed(ward, "B-1", BedStatus.OUT_OF_SERVICE, "Arıza", ADMIN).id();
        LocalDate overdue = service.today().minusDays(3);
        wards.changeStatus(bed, BedStatus.OUT_OF_SERVICE, "Arıza", null, overdue, ADMIN);

        assertThat(service.changeStatus(bed, BedStatus.OUT_OF_SERVICE, "Parça bekleniyor", null, overdue, ADMIN)
            .maintenanceDueOn()).isEqualTo(overdue);
    }
}
