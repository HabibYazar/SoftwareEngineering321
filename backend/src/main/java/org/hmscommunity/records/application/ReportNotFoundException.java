package org.hmscommunity.records.application;

import org.hmscommunity.common.web.ApiException;
import org.springframework.http.HttpStatus;

public class ReportNotFoundException extends ApiException {

    public ReportNotFoundException() {
        super(HttpStatus.NOT_FOUND, "REPORT_NOT_FOUND", "Report not found",
            "This patient has no such report or attachment.");
    }
}
