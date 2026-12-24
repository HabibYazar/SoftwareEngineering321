package org.hmscommunity.laboratory.application;

import java.math.BigDecimal;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.hmscommunity.security.AuthenticatedStaff;

/** Port to the V16 laboratory tables. */
public interface LabRepository {

    List<LabTest> catalog();

    Optional<LabTest> test(String code);

    /** Pending requests, oldest first. */
    List<LabOrder> pending();

    /** Requests of one examination, oldest first. */
    List<LabOrder> byEncounter(UUID encounterId);

    Optional<LabOrder> find(UUID orderId);

    /** Opens a REQUESTED request; the database checks the physician, the examination state and duplicates. */
    UUID request(UUID encounterId, UUID patientId, String testCode, AuthenticatedStaff actor);

    /**
     * Writes the result of a REQUESTED request. The database copies unit and range, computes the flag and sets
     * COMPLETED in the same row update.
     *
     * @return {@code false} if the request does not exist or is no longer REQUESTED
     */
    boolean enterResult(UUID orderId, BigDecimal value, String note, AuthenticatedStaff actor);
}
