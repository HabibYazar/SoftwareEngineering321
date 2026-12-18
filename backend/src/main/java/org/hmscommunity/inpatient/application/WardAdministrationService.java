package org.hmscommunity.inpatient.application;

import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import org.hmscommunity.common.web.ConcurrentUpdateException;
import org.hmscommunity.common.web.FieldViolation;
import org.hmscommunity.common.web.RequestValidationException;
import org.hmscommunity.inpatient.application.WardRepository.BedInfo;
import org.hmscommunity.inpatient.application.WardRepository.CleaningItem;
import org.hmscommunity.inpatient.application.WardRepository.WardInfo;
import org.hmscommunity.inpatient.domain.BedStatus;
import org.hmscommunity.security.AuthenticatedStaff;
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

    public WardAdministrationService(WardRepository wards) {
        this.wards = wards;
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
        BedInfo bed = wards.findBed(bedId).orElseThrow(InpatientProblems::bedNotFound);
        List<FieldViolation> violations = new ArrayList<>();
        if (status == null) {
            violations.add(new FieldViolation("status", "NotNull", "must not be null"));
        }
        String reason = status == null ? null : reason(status, statusReason, violations);
        throwIfAny(violations);
        if (status == BedStatus.OCCUPIED) {
            throw InpatientProblems.bedStatusConflict("A bed becomes occupied only through an admission.");
        }
        if (bed.status() == BedStatus.OCCUPIED) {
            throw InpatientProblems.bedStatusConflict("Discharge the patient to free the bed.");
        }
        wards.changeStatus(bedId, status, reason, actor);
        return wards.findBed(bedId).orElseThrow(InpatientProblems::bedNotFound);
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
