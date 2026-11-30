package org.hmscommunity.records.application;

import java.util.Optional;
import java.util.UUID;
import org.hmscommunity.records.domain.ClinicalNote;
import org.hmscommunity.security.AuthenticatedStaff;

/** Muayene notu kalıcılığı için port (V8 migration'ı). */
public interface ClinicalNoteRepository {

    Optional<ClinicalNote> find(UUID encounterId);

    /** Notu ekler veya günceller; muayene bu sırada tamamlandıysa {@link RecordLockedException} fırlatılır. */
    ClinicalNote save(ClinicalNote note, AuthenticatedStaff actor);
}
