package org.hmscommunity.testsupport;

import java.time.Instant;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import org.hmscommunity.common.web.ConcurrentUpdateException;
import org.hmscommunity.records.application.MedicalHistoryRepository;
import org.hmscommunity.records.domain.MedicalHistory;
import org.hmscommunity.security.AuthenticatedStaff;

/** Veritabanısız testlerde tıbbi geçmiş kalıcılığını (iyimser kilit dahil) taklit eden test dublörü. */
public class InMemoryMedicalHistoryRepository implements MedicalHistoryRepository {

    private final Map<UUID, MedicalHistory> histories = new ConcurrentHashMap<>();

    @Override
    public Optional<MedicalHistory> find(UUID patientId) {
        return Optional.ofNullable(histories.get(patientId));
    }

    @Override
    public synchronized MedicalHistory replace(MedicalHistory history, AuthenticatedStaff actor) {
        long current = find(history.patientId()).map(MedicalHistory::version).orElse(0L);
        if (current != history.version()) {
            throw new ConcurrentUpdateException();
        }
        MedicalHistory saved = new MedicalHistory(history.patientId(), history.entries(), history.allergies(),
            current + 1, Instant.now());
        histories.put(history.patientId(), saved);
        return saved;
    }
}
