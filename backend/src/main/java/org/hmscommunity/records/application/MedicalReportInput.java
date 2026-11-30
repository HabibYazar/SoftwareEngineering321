package org.hmscommunity.records.application;

import java.time.LocalDate;
import org.hmscommunity.records.domain.ReportType;

/** Rapor metni veya PDF ekinden en az biri zorunludur. */
public record MedicalReportInput(ReportType type, String title, LocalDate reportDate, String content) {
}
