package org.hmscommunity.records.application;

/** {@code diagnosis} ve {@code icd10Code} alanlarından en az biri zorunludur. */
public record ClinicalNoteInput(String complaint, String findings, String diagnosis, String icd10Code) {
}
