package org.hmscommunity.inpatient.application;

import java.time.Clock;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import org.hmscommunity.common.HospitalTime;
import org.hmscommunity.common.web.ConcurrentUpdateException;
import org.hmscommunity.common.web.FieldViolation;
import org.hmscommunity.common.web.RequestValidationException;
import org.hmscommunity.inpatient.application.WardRepository.BedInfo;
import org.hmscommunity.inpatient.application.WardRepository.CleaningItem;
import org.hmscommunity.inpatient.application.WardRepository.MaintenanceItem;
import org.hmscommunity.inpatient.application.WardRepository.StaffChoice;
import org.hmscommunity.inpatient.application.WardRepository.WardInfo;
import org.hmscommunity.inpatient.domain.BedStatus;
import org.hmscommunity.security.AuthenticatedStaff;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * US-24 (#315): servis ve yatak yönetimi, yatak durumu ve temizlik listesi.
 *
 * <p>Kurallar (V19): hiç kimse yatağı elle dolu yapamaz; hastası yatan yatağın durumu değişmez, başka servise
 * taşınamaz ve silinemez; içinde hasta yatan servis kapatılamaz; yeni yatak müsait veya gerekçeli kullanım dışı
 * başlar. Temizlik personeli yalnızca temizlik bekleyen yatağı müsait yapabilir (veritabanı izin denetimi).
 */
@Service
@Transactional
public class WardAdministrationService {

    static final int MAX_WARD_NAME = 120;
    static final int MAX_BED_LABEL = 40;
    static final int MAX_REASON = 500;

    private final WardRepository wards;
    private final Clock clock;
    private final HospitalTime hospitalTime;

    @Autowired
    public WardAdministrationService(WardRepository wards, Clock clock, HospitalTime hospitalTime) {
        this.wards = wards;
        this.clock = clock;
        this.hospitalTime = hospitalTime;
    }

    /** For tests without a maintenance date: system clock, hospital time zone. */
    public WardAdministrationService(WardRepository wards) {
        this(wards, Clock.systemUTC(), () -> ZoneId.of("Europe/Istanbul"));
    }

    public WardInfo createWard(String name, AuthenticatedStaff actor) {
        String wardName = wardName(name, null);
        UUID id = wards.createWard(wardName, actor);
        return wards.findWard(id).orElseThrow(InpatientProblems::wardNotFound);
    }

    /** Ad değiştirir, servisi kapatır veya yeniden açar. */
    public WardInfo updateWard(UUID wardId, String name, Boolean active, AuthenticatedStaff actor) {
        wards.findWard(wardId).orElseThrow(InpatientProblems::wardNotFound);
        List<FieldViolation> violations = new ArrayList<>();
        String wardName = text("name", name, MAX_WARD_NAME, true, violations);
        if (active == null) {
            violations.add(new FieldViolation("active", "NotNull", "must not be null"));
        }
        throwIfAny(violations);
        requireUniqueWardName(wardName, wardId);
        wards.updateWard(wardId, wardName, active, actor);
        return wards.findWard(wardId).orElseThrow(InpatientProblems::wardNotFound);
    }

    public BedInfo createBed(UUID wardId, String label, BedStatus status, String statusReason, AuthenticatedStaff actor) {
        wards.findWard(wardId).orElseThrow(InpatientProblems::wardNotFound);
        List<FieldViolation> violations = new ArrayList<>();
        String bedLabel = text("label", label, MAX_BED_LABEL, true, violations);
        BedStatus initial = status == null ? BedStatus.AVAILABLE : status;
        if (initial != BedStatus.AVAILABLE && initial != BedStatus.OUT_OF_SERVICE) {
            violations.add(new FieldViolation("status", "NotAllowed", "a new bed is AVAILABLE or OUT_OF_SERVICE"));
        }
        String reason = reason(initial, statusReason, violations);
        throwIfAny(violations);
        requireUniqueLabel(wardId, bedLabel, null);
        UUID id = wards.createBed(wardId, bedLabel, initial, reason, actor);
        return wards.findBed(id).orElseThrow(InpatientProblems::bedNotFound);
    }

    /** Yatağın adını değiştirir veya başka servise taşır (hastası yatan yatak taşınamaz, HB010). */
    public BedInfo updateBed(UUID bedId, UUID wardId, String label, Long version, AuthenticatedStaff actor) {
        wards.findBed(bedId).orElseThrow(InpatientProblems::bedNotFound);
        List<FieldViolation> violations = new ArrayList<>();
        String bedLabel = text("label", label, MAX_BED_LABEL, true, violations);
        if (wardId == null) {
            violations.add(new FieldViolation("wardId", "NotNull", "must not be null"));
        }
        if (version == null) {
            violations.add(new FieldViolation("version", "NotNull", "must not be null"));
        }
        throwIfAny(violations);
        wards.findWard(wardId).orElseThrow(InpatientProblems::wardNotFound);
        requireUniqueLabel(wardId, bedLabel, bedId);
        if (!wards.updateBed(bedId, wardId, bedLabel, version, actor)) {
            throw new ConcurrentUpdateException();
        }
        return wards.findBed(bedId).orElseThrow(InpatientProblems::bedNotFound);
    }

    public void deleteBed(UUID bedId, AuthenticatedStaff actor) {
        BedInfo bed = wards.findBed(bedId).orElseThrow(InpatientProblems::bedNotFound);
        if (bed.status() == BedStatus.OCCUPIED) {
            throw InpatientProblems.bedStatusConflict("A bed with an admitted patient cannot be removed.");
        }
        wards.deleteBed(bedId, actor);
    }

    /**
     * Müsait, temizlik bekliyor veya kullanım dışı. Dolu durumu yalnızca yatışla gelir (409). Hangi rolün hangi
     * geçişi yapabileceğini veritabanı denetler (temizlik personeli yalnızca CLEANING -> AVAILABLE, aksi halde 403).
     */
    public BedInfo changeStatus(UUID bedId, BedStatus status, String statusReason, AuthenticatedStaff actor) {
        return changeStatus(bedId, status, statusReason, null, null, actor);
    }

    /**
     * Changes the status of a bed without a patient. #361 (V30): an OUT_OF_SERVICE bed may carry the staff member
     * responsible for the repair and the expected end date; both are optional, any other status takes none. A new or
     * changed date can't be in the past (hospital time); an unchanged overdue date stays and shows as overdue. Only
     * staff members with an active account can be chosen.
     */
    public BedInfo changeStatus(UUID bedId, BedStatus status, String statusReason, UUID maintenanceResponsibleId,
            LocalDate maintenanceDueOn, AuthenticatedStaff actor) {
        BedInfo bed = wards.findBed(bedId).orElseThrow(InpatientProblems::bedNotFound);
        List<FieldViolation> violations = new ArrayList<>();
        if (status == null) {
            violations.add(new FieldViolation("status", "NotNull", "must not be null"));
        }
        String reason = status == null ? null : reason(status, statusReason, violations);
        maintenancePlan(bed, status, maintenanceResponsibleId, maintenanceDueOn, violations);
        throwIfAny(violations);
        if (status == BedStatus.OCCUPIED) {
            throw InpatientProblems.bedStatusConflict("A bed becomes occupied only through an admission.");
        }
        if (bed.status() == BedStatus.OCCUPIED) {
            throw InpatientProblems.bedStatusConflict("Discharge the patient to free the bed.");
        }
        wards.changeStatus(bedId, status, reason, maintenanceResponsibleId, maintenanceDueOn, actor);
        return wards.findBed(bedId).orElseThrow(InpatientProblems::bedNotFound);
    }

    /** #361: out-of-service beds with their plan; the earliest date first. */
    @Transactional(readOnly = true)
    public List<MaintenanceItem> maintenanceWorklist() {
        return wards.maintenanceWorklist();
    }

    /** #361: staff members who can be made responsible for a repair. */
    @Transactional(readOnly = true)
    public List<StaffChoice> maintenanceStaff() {
        return wards.maintenanceStaff();
    }

    /** Hospital "today" for the maintenance date rule. */
    public LocalDate today() {
        return clock.instant().atZone(hospitalTime.zone()).toLocalDate();
    }

    private void maintenancePlan(BedInfo bed, BedStatus status, UUID responsibleId, LocalDate dueOn,
            List<FieldViolation> violations) {
        if (status != BedStatus.OUT_OF_SERVICE) {
            if (responsibleId != null) {
                violations.add(new FieldViolation("maintenanceResponsibleId", "NotAllowed", "is only for OUT_OF_SERVICE"));
            }
            if (dueOn != null) {
                violations.add(new FieldViolation("maintenanceDueOn", "NotAllowed", "is only for OUT_OF_SERVICE"));
            }
            return;
        }
        if (dueOn != null && !dueOn.equals(bed.maintenanceDueOn()) && dueOn.isBefore(today())) {
            violations.add(new FieldViolation("maintenanceDueOn", "InPast", "must not be in the past"));
        }
        if (responsibleId != null && !responsibleId.equals(bed.maintenanceResponsibleId())
                && !wards.isAssignableStaff(responsibleId)) {
            violations.add(new FieldViolation("maintenanceResponsibleId", "NotAllowed",
                "must be a staff member with an active account"));
        }
    }

    @Transactional(readOnly = true)
    public List<CleaningItem> cleaningWorklist() {
        return wards.cleaningWorklist();
    }

    private String wardName(String name, UUID exceptWardId) {
        List<FieldViolation> violations = new ArrayList<>();
        String wardName = text("name", name, MAX_WARD_NAME, true, violations);
        throwIfAny(violations);
        requireUniqueWardName(wardName, exceptWardId);
        return wardName;
    }

    private void requireUniqueWardName(String name, UUID exceptWardId) {
        if (wards.wardNameTaken(name, exceptWardId)) {
            throw new RequestValidationException(List.of(new FieldViolation("name", "Unique", "is already in use")));
        }
    }

    private void requireUniqueLabel(UUID wardId, String label, UUID exceptBedId) {
        if (wards.bedLabelTaken(wardId, label, exceptBedId)) {
            throw new RequestValidationException(List.of(
                new FieldViolation("label", "Unique", "is already used by another bed of this ward")));
        }
    }

    /** Kullanım dışı gerekçe ister; diğer durumlarda gerekçe isteğe bağlıdır. */
    private static String reason(BedStatus status, String value, List<FieldViolation> violations) {
        String reason = text("statusReason", value, MAX_REASON, false, violations);
        if (status == BedStatus.OUT_OF_SERVICE && reason == null) {
            violations.add(new FieldViolation("statusReason", "NotBlank", "is required for OUT_OF_SERVICE"));
        }
        return reason;
    }

    private static String text(String field, String value, int maxLength, boolean required, List<FieldViolation> violations) {
        String text = value == null ? "" : value.strip().replaceAll("\\s+", " ");
        if (text.isEmpty()) {
            if (required) {
                violations.add(new FieldViolation(field, "NotBlank", "must not be blank"));
            }
            return required ? text : null;
        }
        if (text.length() > maxLength) {
            violations.add(new FieldViolation(field, "Size", "size must be between 1 and " + maxLength));
        }
        if (text.chars().anyMatch(Character::isISOControl)) {
            violations.add(new FieldViolation(field, "Pattern", "must not contain control characters"));
        }
        return text;
    }

    private static void throwIfAny(List<FieldViolation> violations) {
        if (!violations.isEmpty()) {
            throw new RequestValidationException(violations);
        }
    }
}
