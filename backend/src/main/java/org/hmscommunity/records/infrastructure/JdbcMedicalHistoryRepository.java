package org.hmscommunity.records.infrastructure;

import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.EnumMap;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import org.hmscommunity.common.persistence.DatabaseAccess;
import org.hmscommunity.common.web.ConcurrentUpdateException;
import org.hmscommunity.records.application.MedicalHistoryRepository;
import org.hmscommunity.records.domain.Allergy;
import org.hmscommunity.records.domain.AllergyType;
import org.hmscommunity.records.domain.HistoryCategory;
import org.hmscommunity.records.domain.MedicalHistory;
import org.hmscommunity.security.AuthenticatedStaff;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;

/**
 * US-17.2: tıbbi geçmişi PostgreSQL'de saklar (V7). Başlık satırının sürümü yazmadan önce tek ifadeyle
 * ilerletilir; aynı sürümü okuyan iki istekten yalnızca biri devam eder.
 */
@Repository
class JdbcMedicalHistoryRepository implements MedicalHistoryRepository {

    private static final Locale TURKISH = Locale.forLanguageTag("tr-TR");

    private final DatabaseAccess database;

    JdbcMedicalHistoryRepository(DatabaseAccess database) {
        this.database = database;
    }

    private record EntryRow(UUID id, HistoryCategory category, String description) {
    }

    private record AllergyRow(UUID id, Allergy allergy) {
    }

    @Override
    @Transactional(readOnly = true)
    public Optional<MedicalHistory> find(UUID patientId) {
        return database.jdbc().sql("SELECT version, updated_at FROM patient_medical_histories WHERE patient_id = ?")
            .param(patientId)
            .query((row, rowNumber) -> new MedicalHistory(patientId, entries(patientId),
                activeAllergies(patientId).stream().map(AllergyRow::allergy).toList(), row.getLong("version"),
                row.getObject("updated_at", OffsetDateTime.class).toInstant()))
            .optional();
    }

    private Map<HistoryCategory, List<String>> entries(UUID patientId) {
        Map<HistoryCategory, List<String>> entries = new EnumMap<>(HistoryCategory.class);
        activeEntries(patientId).forEach(row ->
            entries.computeIfAbsent(row.category(), category -> new ArrayList<>()).add(row.description()));
        return entries;
    }

    @Override
    @Transactional
    public MedicalHistory replace(MedicalHistory history, AuthenticatedStaff actor) {
        database.bind(actor.accountId(), actor.sessionId());
        claimVersion(history);
        replaceEntries(history);
        replaceAllergies(history);
        return find(history.patientId()).orElseThrow();
    }

    private void claimVersion(MedicalHistory history) {
        int claimed = history.version() == 0
            ? database.jdbc().sql("INSERT INTO patient_medical_histories (patient_id) VALUES (?) ON CONFLICT DO NOTHING")
                .param(history.patientId()).update()
            : database.jdbc().sql("UPDATE patient_medical_histories SET version = version + 1 WHERE patient_id = ? AND version = ?")
                .params(history.patientId(), history.version()).update();
        if (claimed == 0) {
            throw new ConcurrentUpdateException();
        }
    }

    private void replaceEntries(MedicalHistory history) {
        Map<String, EntryRow> existing = new HashMap<>();
        activeEntries(history.patientId()).forEach(row -> existing.put(key(row.category(), row.description()), row));
        List<EntryRow> added = new ArrayList<>();
        history.entries().forEach((category, descriptions) -> descriptions.forEach(description -> {
            EntryRow current = existing.remove(key(category, description));
            if (current == null) {
                added.add(new EntryRow(UUID.randomUUID(), category, description));
            } else if (!current.description().equals(description)) {
                database.jdbc().sql("UPDATE medical_history_entries SET description = ?, version = version + 1 WHERE id = ?")
                    .params(description, current.id()).update();
            }
        }));
        existing.values().forEach(removed -> markRemoved("medical_history_entries", removed.id()));
        added.forEach(row -> database.jdbc().sql("""
                INSERT INTO medical_history_entries (id, patient_id, category, description) VALUES (?, ?, ?, ?)""")
            .params(row.id(), history.patientId(), row.category().name(), row.description()).update());
    }

    private void replaceAllergies(MedicalHistory history) {
        Map<String, AllergyRow> existing = new HashMap<>();
        activeAllergies(history.patientId())
            .forEach(row -> existing.put(key(row.allergy().type(), row.allergy().substance()), row));
        List<Allergy> added = new ArrayList<>();
        history.allergies().forEach(allergy -> {
            AllergyRow current = existing.remove(key(allergy.type(), allergy.substance()));
            if (current == null) {
                added.add(allergy);
            } else if (!current.allergy().equals(allergy)) {
                database.jdbc().sql("UPDATE patient_allergies SET substance = ?, notes = ?, version = version + 1 WHERE id = ?")
                    .params(allergy.substance(), allergy.notes(), current.id()).update();
            }
        });
        existing.values().forEach(removed -> markRemoved("patient_allergies", removed.id()));
        added.forEach(allergy -> database.jdbc().sql("""
                INSERT INTO patient_allergies (patient_id, type, substance, notes) VALUES (?, ?, ?, ?)""")
            .params(history.patientId(), allergy.type().name(), allergy.substance(), allergy.notes()).update());
    }

    /** {@code table} yalnızca bu sınıftaki sabitlerdir; kullanıcı girdisi değildir. */
    private void markRemoved(String table, UUID id) {
        database.jdbc().sql("UPDATE " + table + " SET removed_at = now(), version = version + 1 WHERE id = ?")
            .param(id).update();
    }

    private List<EntryRow> activeEntries(UUID patientId) {
        return database.jdbc().sql("""
                SELECT id, category, description FROM medical_history_entries
                WHERE patient_id = ? AND removed_at IS NULL
                ORDER BY description COLLATE "tr-TR-x-icu", id
                """)
            .param(patientId)
            .query((row, rowNumber) -> new EntryRow(row.getObject("id", UUID.class),
                HistoryCategory.valueOf(row.getString("category")), row.getString("description")))
            .list();
    }

    private List<AllergyRow> activeAllergies(UUID patientId) {
        return database.jdbc().sql("""
                SELECT id, type, substance, notes FROM patient_allergies
                WHERE patient_id = ? AND removed_at IS NULL
                ORDER BY substance COLLATE "tr-TR-x-icu", id
                """)
            .param(patientId)
            .query((row, rowNumber) -> new AllergyRow(row.getObject("id", UUID.class),
                new Allergy(AllergyType.valueOf(row.getString("type")), row.getString("substance"), row.getString("notes"))))
            .list();
    }

    private static String key(Enum<?> group, String text) {
        return group.name() + "|" + text.toLowerCase(TURKISH);
    }
}
