package org.hmscommunity.laboratory.application;

import org.hmscommunity.common.web.ApiException;
import org.springframework.http.HttpStatus;

/** HTTP problems of the laboratory module. */
public final class LabProblems {

    private LabProblems() {
    }

    public static ApiException orderNotFound() {
        return new ApiException(HttpStatus.NOT_FOUND, "LAB_REQUEST_NOT_FOUND", "Laboratory request not found",
            "No laboratory request exists with this identifier.");
    }

    public static ApiException resultNotAvailable() {
        return new ApiException(HttpStatus.NOT_FOUND, "LAB_RESULT_NOT_FOUND", "Laboratory result not available",
            "No result has been entered for this laboratory request yet.");
    }

    public static ApiException alreadyCompleted() {
        return new ApiException(HttpStatus.CONFLICT, "LAB_REQUEST_STATE_CONFLICT", "Laboratory request state conflict",
            "The laboratory request status does not allow this operation.");
    }
}
