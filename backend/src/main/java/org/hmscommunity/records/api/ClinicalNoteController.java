package org.hmscommunity.records.api;

import java.util.List;
import java.util.UUID;
import org.hmscommunity.records.application.ClinicalNoteInput;
import org.hmscommunity.records.application.ClinicalNoteService;
import org.hmscommunity.records.application.Icd10Catalog;
import org.hmscommunity.records.domain.Icd10Code;
import org.hmscommunity.security.AuthenticatedStaff;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** US-17.1 (#119): muayene notu ve tanı uç noktaları. */
@RestController
@RequestMapping("/api/v1")
class ClinicalNoteController {

    private final ClinicalNoteService notes;
    private final Icd10Catalog icd10;

    ClinicalNoteController(ClinicalNoteService notes, Icd10Catalog icd10) {
        this.notes = notes;
        this.icd10 = icd10;
    }

    @GetMapping("/encounters/{encounterId}/clinical-note")
    ClinicalNoteResponse get(@PathVariable UUID encounterId, @AuthenticationPrincipal AuthenticatedStaff actor) {
        return ClinicalNoteResponse.from(notes.get(encounterId, actor));
    }

    @PutMapping("/encounters/{encounterId}/clinical-note")
    ClinicalNoteResponse save(@PathVariable UUID encounterId, @RequestBody ClinicalNoteInput input,
            @AuthenticationPrincipal AuthenticatedStaff actor) {
        return ClinicalNoteResponse.from(notes.save(encounterId, input, actor));
    }

    /** Tanı seçimi için önceden tanımlı ICD-10 alt kümesi. */
    @GetMapping("/icd10-codes")
    List<Icd10Code> icd10Codes() {
        return icd10.active();
    }
}
