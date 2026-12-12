package org.hmscommunity.records.application;

import java.util.List;
import java.util.UUID;

/** US-18 (#141): hastanın geçmiş muayenelerini en yeniden eskiye listeleyen okuma portu. */
public interface ExaminationHistoryRepository {

    List<ExaminationSummary> findByPatient(UUID patientId);
}
