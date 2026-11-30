package org.hmscommunity.records.application;

import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.hmscommunity.records.domain.MedicalReport;
import org.hmscommunity.security.AuthenticatedStaff;

/** Tıbbi rapor kalıcılığı için port (V9 migration'ı). Dosyanın nerede saklandığını yalnızca bu port bilir. */
public interface MedicalReportRepository {

    /** Kronolojik: rapor tarihi, ardından oluşturulma anı. Metin ve dosya içeriği okunmaz ({@code content} null). */
    List<MedicalReport> findByPatient(UUID patientId);

    /** Rapor yalnızca kendi hastasının altında bulunur. */
    Optional<MedicalReport> find(UUID patientId, UUID reportId);

    Optional<byte[]> findFile(UUID reportId);

    /** Raporu ve varsa dosyasını aynı işlemde ekler. {@code file}, rapor eksizse {@code null}'dır. */
    MedicalReport insert(MedicalReport report, byte[] file, AuthenticatedStaff actor);
}
