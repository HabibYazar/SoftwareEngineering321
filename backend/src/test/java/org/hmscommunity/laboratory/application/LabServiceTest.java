package org.hmscommunity.laboratory.application;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.math.BigDecimal;
import java.time.Clock;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import org.hmscommunity.common.web.ApiException;
import org.hmscommunity.common.web.RequestValidationException;
import org.hmscommunity.outpatient.EncounterReference;
import org.hmscommunity.security.AuthenticatedStaff;
import org.hmscommunity.security.StaffRole;
import org.hmscommunity.security.audit.AuditService;
import org.hmscommunity.testsupport.RecordingAuditEventStore;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;

/** #153: validation and orchestration of {@link LabService}; classification itself is tested against PostgreSQL. */
class LabServiceTest {

    private static final AuthenticatedStaff LAB =
        new AuthenticatedStaff(UUID.randomUUID(), "test.lab", StaffRole.LAB_TECHNICIAN, UUID.randomUUID());
    private static final LabTest HGB = new LabTest("HGB", "Hemoglobin", "Hemoglobin", "g/dL", new BigDecimal("12.0"),
        new BigDecimal("17.5"));

    private final FakeRepository repository = new FakeRepository();
    private final RecordingAuditEventStore audit = new RecordingAuditEventStore();
    private final UUID encounterId = UUID.randomUUID();
    private final UUID patientId = UUID.randomUUID();
    private final LabService service = new LabService(repository,
        id -> id.equals(encounterId) ? Optional.of(new EncounterReference(id, UUID.randomUUID(), patientId, UUID.randomUUID(), true))
            : Optional.empty(),
        new AuditService(audit, Clock.systemUTC()));

    @Test
    void validResultIsPassedOnNormalized() {
        UUID order = repository.add(HGB);
        service.enterResult(order, " 13.50 ", "g/dL", "  note  ", LAB);
        assertThat(repository.entered).containsEntry(order, new BigDecimal("13.5"));
        assertThat(repository.notes).containsEntry(order, "note");
    }

    @Test
    void invalidValuesAreRejectedBeforeTheDatabase() {
        UUID order = repository.add(HGB);
        for (String bad : new String[] {null, " ", "abc", "-0.1", "1000000", "1.00001", "NaN"}) {
            assertThatThrownBy(() -> service.enterResult(order, bad, null, null, LAB))
                .as(String.valueOf(bad)).isInstanceOf(RequestValidationException.class);
        }
        assertThatThrownBy(() -> service.enterResult(order, "13", "mg/dL", null, LAB))
            .isInstanceOf(RequestValidationException.class);
        assertThatThrownBy(() -> service.enterResult(order, "13", null, "x".repeat(501), LAB))
            .isInstanceOf(RequestValidationException.class);
        assertThat(repository.entered).isEmpty();
    }

    @Test
    void completedRequestAndLostRaceAreConflicts() {
        UUID order = repository.add(HGB);
        service.enterResult(order, "13", null, null, LAB);
        assertThatThrownBy(() -> service.enterResult(order, "14", null, null, LAB))
            .isInstanceOfSatisfying(ApiException.class, ex -> assertThat(ex.status()).isEqualTo(HttpStatus.CONFLICT));

        UUID raced = repository.add(HGB);
        repository.loseRace = true;
        assertThatThrownBy(() -> service.enterResult(raced, "14", null, null, LAB))
            .isInstanceOfSatisfying(ApiException.class, ex -> assertThat(ex.status()).isEqualTo(HttpStatus.CONFLICT));
    }

    @Test
    void unknownOrderOrEncounterIsNotFoundAndUnknownTestIsInvalid() {
        assertThatThrownBy(() -> service.enterResult(UUID.randomUUID(), "1", null, null, LAB))
            .isInstanceOfSatisfying(ApiException.class, ex -> assertThat(ex.status()).isEqualTo(HttpStatus.NOT_FOUND));
        assertThatThrownBy(() -> service.request(UUID.randomUUID(), "HGB", LAB))
            .isInstanceOfSatisfying(ApiException.class, ex -> assertThat(ex.status()).isEqualTo(HttpStatus.NOT_FOUND));
        assertThatThrownBy(() -> service.request(encounterId, "XYZ", LAB)).isInstanceOf(RequestValidationException.class);
        assertThatThrownBy(() -> service.request(null, " ", LAB)).isInstanceOf(RequestValidationException.class);
    }

    @Test
    void worklistRecordsEachShownPatientOnce() {
        repository.add(HGB);
        repository.add(HGB);
        assertThat(service.worklist(LAB)).hasSize(2);
        assertThat(audit.events()).hasSize(1);
        assertThat(audit.events().get(0).resourceId()).isEqualTo(patientId);
        assertThat(audit.events().get(0).details()).containsEntry("accessChannel", "LAB_WORKLIST");
    }

    private final class FakeRepository implements LabRepository {
        final Map<UUID, LabOrder> orders = new LinkedHashMap<>();
        final Map<UUID, BigDecimal> entered = new LinkedHashMap<>();
        final Map<UUID, String> notes = new LinkedHashMap<>();
        boolean loseRace;

        UUID add(LabTest test) {
            UUID id = UUID.randomUUID();
            orders.put(id, new LabOrder(id, encounterId, patientId, "Synthetic Patient", test, LabOrderStatus.REQUESTED,
                Instant.now(), "Dr. Synthetic", null));
            return id;
        }

        @Override public List<LabTest> catalog() { return List.of(HGB); }
        @Override public Optional<LabTest> test(String code) { return code.equals("HGB") ? Optional.of(HGB) : Optional.empty(); }
        @Override public List<LabOrder> pending() {
            return orders.values().stream().filter(o -> o.status() == LabOrderStatus.REQUESTED).toList();
        }
        @Override public List<LabOrder> byEncounter(UUID id) { return new ArrayList<>(orders.values()); }
        @Override public Optional<LabOrder> find(UUID id) { return Optional.ofNullable(orders.get(id)); }
        @Override public UUID request(UUID encounter, UUID patient, String code, AuthenticatedStaff actor) { return add(HGB); }

        @Override
        public boolean enterResult(UUID id, BigDecimal value, String note, AuthenticatedStaff actor) {
            if (loseRace) {
                return false;
            }
            LabOrder o = orders.get(id);
            entered.put(id, value);
            notes.put(id, note);
            orders.put(id, new LabOrder(id, o.encounterId(), o.patientId(), o.patientName(), o.test(), LabOrderStatus.COMPLETED,
                o.requestedAt(), o.requestedBy(), new LabOrder.Result(value, note, LabFlag.NORMAL, o.test().unit(),
                    o.test().referenceLow(), o.test().referenceHigh(), Instant.now())));
            return true;
        }
    }
}
