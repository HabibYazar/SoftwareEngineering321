package org.hmscommunity.records.api;

import com.fasterxml.jackson.annotation.JsonInclude;
import java.time.Instant;
import java.util.UUID;
import org.hmscommunity.records.application.ClinicalNoteView;
import org.hmscommunity.records.domain.ClinicalNote;

/** OpenAPI {@code ClinicalNote}. {@code editable} false ise muayene tamamlanmıştır ve not salt okunurdur. */
@JsonInclude(JsonInclude.Include.NON_NULL)
public record ClinicalNoteResponse(UUID encounterId, UUID patientId, String complaint, String findings,
        String diagnosis, String icd10Code, boolean editable, Instant updatedAt) {

    static ClinicalNoteResponse from(ClinicalNoteView view) {
        ClinicalNote note = view.note();
        return new ClinicalNoteResponse(note.encounterId(), note.patientId(), note.complaint(), note.findings(),
            note.diagnosis(), note.icd10Code(), view.editable(), note.updatedAt());
    }
}
