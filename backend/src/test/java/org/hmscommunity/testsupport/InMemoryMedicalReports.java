package org.hmscommunity.testsupport;

import java.time.Instant;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import org.hmscommunity.records.application.MedicalReportRepository;
import org.hmscommunity.records.domain.MedicalReport;
import org.hmscommunity.security.AuthenticatedStaff;

/** Veritabanısız testlerde rapor kalıcılığını taklit eden test dublörü. */
public class InMemoryMedicalReports implements MedicalReportRepository {

    private final Map<UUID, MedicalReport> reports = new ConcurrentHashMap<>();
    private final Map<UUID, byte[]> files = new ConcurrentHashMap<>();

    @Override
    public List<MedicalReport> findByPatient(UUID patientId) {
        return reports.values().stream().filter(r -> r.patientId().equals(patientId))
            .sorted(Comparator.comparing(MedicalReport::reportDate)).toList();
    }

    @Override
    public Optional<MedicalReport> find(UUID patientId, UUID reportId) {
        return Optional.ofNullable(reports.get(reportId)).filter(r -> r.patientId().equals(patientId));
    }

    @Override
    public Optional<byte[]> findFile(UUID reportId) {
        return Optional.ofNullable(files.get(reportId));
    }

    @Override
    public MedicalReport insert(MedicalReport r, byte[] file, AuthenticatedStaff actor) {
        MedicalReport saved = new MedicalReport(r.id(), r.patientId(), r.type(), r.title(), r.reportDate(), r.content(),
            r.authorId(), "Dr. Deneme Hekim", r.attachment(), Instant.now());
        reports.put(saved.id(), saved);
        if (file != null) {
            files.put(saved.id(), file);
        }
        return saved;
    }

    public int count() {
        return reports.size();
    }
}
