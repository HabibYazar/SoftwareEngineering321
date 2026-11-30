package org.hmscommunity.records.application;

import org.hmscommunity.records.domain.ClinicalNote;

/** @param editable muayene sürüyor mu; {@code false} ise not salt okunurdur */
public record ClinicalNoteView(ClinicalNote note, boolean editable) {
}
