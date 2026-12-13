package org.hmscommunity.inpatient.application;

import java.util.List;
import java.util.UUID;

/** Read-only ward/bed census. No patient identifiers or admissions are exposed. */
public interface WardOccupancyRepository {
    List<Ward> list();

    record Ward(UUID id, String name, List<Bed> beds) {
    }

    record Bed(UUID id, String label, boolean occupied) {
    }
}
