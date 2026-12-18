package org.hmscommunity.appointments.application;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import org.hmscommunity.appointments.application.ShiftRepository.PhysicianShift;
import org.hmscommunity.appointments.application.ShiftService.ShiftInput;
import org.hmscommunity.appointments.domain.ShiftType;
import org.hmscommunity.common.web.ApiException;
import org.hmscommunity.common.web.ConcurrentUpdateException;
import org.hmscommunity.common.web.FieldViolation;
import org.hmscommunity.common.web.RequestValidationException;
import org.hmscommunity.security.AuthenticatedStaff;
import org.hmscommunity.security.StaffRole;
import org.hmscommunity.testsupport.InMemoryAppointmentRepository;
import org.hmscommunity.testsupport.MutableClock;
import org.junit.jupiter.api.Test;

/** US-25 (#320): vardiya kuralları. Veritabanı kuralları (HB011, HB012) PostgreSQL testlerindedir. */
class ShiftServiceTest {

    private static final AuthenticatedStaff ADMIN =
        new AuthenticatedStaff(UUID.randomUUID(), "test.administrator", StaffRole.ADMINISTRATOR, UUID.randomUUID());
    private static final UUID PHYSICIAN = UUID.randomUUID();
    private static final UUID NURSE = UUID.randomUUID();
    private static final Instant MONDAY_EIGHT = Instant.parse("2026-12-21T05:00:00Z");

    /** Bellekte vardiya tutan dublör; çakışma ve sürüm kurallarını taklit eder. */
    private static final class Shifts implements ShiftRepository {
        final Map<UUID, PhysicianShift> rows = new HashMap<>();

        @Override public Optional<Boolean> isPhysicianCategory(UUID id) {
            return id.equals(PHYSICIAN) ? Optional.of(true) : id.equals(NURSE) ? Optional.of(false) : Optional.empty();
        }
        @Override public boolean overlaps(UUID physician, Instant start, Instant end, UUID except) {
            return rows.values().stream().anyMatch(s -> s.physicianId().equals(physician) && !s.id().equals(except)
                && s.startsAt().isBefore(end) && start.isBefore(s.endsAt()));
        }
        @Override public List<PhysicianShift> find(UUID physician, Instant from, Instant to) {
            return rows.values().stream().filter(s -> (physician == null || s.physicianId().equals(physician))
                && s.startsAt().isBefore(to) && s.endsAt().isAfter(from)).toList();
        }
        @Override public Optional<PhysicianShift> findById(UUID id) { return Optional.ofNullable(rows.get(id)); }
        @Override public UUID insert(PhysicianShift s, AuthenticatedStaff actor) {
            UUID id = UUID.randomUUID();
            rows.put(id, copy(s, id, 0));
            return id;
        }
        @Override public boolean update(PhysicianShift s, long version, AuthenticatedStaff actor) {
            if (rows.get(s.id()).version() != version) {
                return false;
            }
            rows.put(s.id(), copy(s, s.id(), version + 1));
            return true;
        }
        @Override public void delete(UUID id, AuthenticatedStaff actor) { rows.remove(id); }

        private static PhysicianShift copy(PhysicianShift s, UUID id, long version) {
            BigDecimal hours = BigDecimal.valueOf(java.time.Duration.between(s.startsAt(), s.endsAt()).toMinutes())
                .divide(BigDecimal.valueOf(60), 2, java.math.RoundingMode.HALF_UP);
            return new PhysicianShift(id, s.physicianId(), "Dr. Sentetik", s.shiftType(), s.startsAt(), s.endsAt(), hours,
                s.note(), version);
        }
    }

    private final Shifts shifts = new Shifts();
    private final ShiftService service = new ShiftService(shifts, () -> InMemoryAppointmentRepository.ZONE,
        new MutableClock(Instant.parse("2026-12-19T10:00:00Z")));

    private static ShiftInput input(Instant start, Instant end, String hours) {
        return new ShiftInput(PHYSICIAN, ShiftType.ON_CALL, start, end, hours == null ? null : new BigDecimal(hours), null, null);
    }

    private List<String> violations(ShiftInput input) {
        RequestValidationException[] captured = new RequestValidationException[1];
        assertThatThrownBy(() -> service.create(input, ADMIN)).isInstanceOfSatisfying(RequestValidationException.class,
            ex -> captured[0] = ex);
        return captured[0].violations().stream().map((FieldViolation v) -> v.field() + " " + v.code()).toList();
    }

    @Test
    void durationInHoursBecomesTheEndAndMultiDayShiftsStayOneRecord() {
        PhysicianShift shift = service.create(input(MONDAY_EIGHT, null, "72"), ADMIN);

        assertThat(shift.endsAt()).isEqualTo(MONDAY_EIGHT.plusSeconds(72 * 3600));
        assertThat(shift.durationHours()).isEqualByComparingTo("72");
        assertThat(shifts.rows).hasSize(1);
        assertThat(service.create(input(MONDAY_EIGHT.minusSeconds(5400), MONDAY_EIGHT, null), ADMIN).durationHours())
            .as("back-to-back shift").isEqualByComparingTo("1.5");
    }

    @Test
    void invalidShiftsAreRejectedTogether() {
        assertThat(violations(new ShiftInput(null, null, null, null, null, "x".repeat(501), null)))
            .containsExactly("physicianId NotNull", "shiftType NotNull", "startsAt NotNull", "endsAt NotNull", "note Size");
        assertThat(violations(input(MONDAY_EIGHT, MONDAY_EIGHT.plusSeconds(3600), "1"))).containsExactly("durationHours OnlyOne");
        assertThat(violations(input(MONDAY_EIGHT, MONDAY_EIGHT, null))).containsExactly("endsAt END_BEFORE_START");
        assertThat(violations(input(MONDAY_EIGHT.plusSeconds(60), MONDAY_EIGHT.plusSeconds(3600), null)))
            .containsExactly("startsAt SlotAlignment");
        assertThat(violations(input(MONDAY_EIGHT, MONDAY_EIGHT.plusSeconds(3660), null))).containsExactly("endsAt SlotAlignment");
        assertThat(violations(input(MONDAY_EIGHT, null, "0.1"))).containsExactly("durationHours Range");
        assertThat(violations(input(MONDAY_EIGHT, null, "-2"))).containsExactly("durationHours Range");
        assertThat(violations(input(MONDAY_EIGHT, null, "9000"))).containsExactly("durationHours Range");
    }

    @Test
    void shiftsOfOnePhysicianMustNotOverlapAndOnlyPhysiciansGetShifts() {
        service.create(input(MONDAY_EIGHT, null, "24"), ADMIN);

        assertThatThrownBy(() -> service.create(input(MONDAY_EIGHT.plusSeconds(3600), null, "2"), ADMIN))
            .isInstanceOfSatisfying(ApiException.class, ex -> {
                assertThat(ex.code()).isEqualTo("SHIFT_OVERLAP");
                assertThat(ex.status().value()).isEqualTo(400);
            });
        assertThatThrownBy(() -> service.create(new ShiftInput(NURSE, ShiftType.DAY, MONDAY_EIGHT, null, BigDecimal.ONE, null, null), ADMIN))
            .isInstanceOfSatisfying(ApiException.class, ex -> assertThat(ex.code()).isEqualTo("SHIFT_STAFF_NOT_PHYSICIAN"));
        assertThatThrownBy(() -> service.create(new ShiftInput(UUID.randomUUID(), ShiftType.DAY, MONDAY_EIGHT, null, BigDecimal.ONE,
                null, null), ADMIN))
            .isInstanceOf(ClinicianNotFoundException.class);
    }

    @Test
    void updatesUseTheVersionAndMayKeepTheirOwnTime() {
        PhysicianShift shift = service.create(input(MONDAY_EIGHT, null, "8"), ADMIN);
        ShiftInput longer = new ShiftInput(PHYSICIAN, ShiftType.NIGHT, MONDAY_EIGHT, null, new BigDecimal("12"), " Not ", 0L);

        PhysicianShift updated = service.update(shift.id(), longer, ADMIN);
        assertThat(updated.durationHours()).isEqualByComparingTo("12");
        assertThat(updated.note()).isEqualTo("Not");
        assertThatThrownBy(() -> service.update(shift.id(), longer, ADMIN)).isInstanceOf(ConcurrentUpdateException.class);
        assertThatThrownBy(() -> service.update(shift.id(), input(MONDAY_EIGHT, null, "1"), ADMIN))
            .isInstanceOf(RequestValidationException.class);
        assertThatThrownBy(() -> service.update(UUID.randomUUID(), longer, ADMIN))
            .isInstanceOfSatisfying(ApiException.class, ex -> assertThat(ex.code()).isEqualTo("SHIFT_NOT_FOUND"));

        service.delete(shift.id(), ADMIN);
        assertThat(shifts.rows).isEmpty();
        assertThatThrownBy(() -> service.delete(shift.id(), ADMIN)).isInstanceOf(ApiException.class);
    }

    @Test
    void listingUsesHospitalDaysWithADefaultAndBoundedWindow() {
        service.create(input(MONDAY_EIGHT, null, "8"), ADMIN);

        assertThat(service.list(PHYSICIAN, null, null)).hasSize(1);
        assertThat(service.list(null, LocalDate.of(2026, 12, 21), LocalDate.of(2026, 12, 21))).hasSize(1);
        assertThat(service.list(PHYSICIAN, LocalDate.of(2026, 12, 22), null)).isEmpty();
        assertThatThrownBy(() -> service.list(null, LocalDate.of(2026, 12, 21), LocalDate.of(2026, 12, 20)))
            .isInstanceOf(RequestValidationException.class);
        assertThatThrownBy(() -> service.list(null, LocalDate.of(2026, 1, 1), LocalDate.of(2027, 12, 31)))
            .isInstanceOf(RequestValidationException.class);
        assertThat(new ArrayList<>(service.list(null, null, null))).hasSize(1);
    }
}
