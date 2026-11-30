package org.hmscommunity.records.application;

import org.hmscommunity.common.web.ApiException;
import org.springframework.http.HttpStatus;

public class FileTooLargeException extends ApiException {

    public FileTooLargeException() {
        super(HttpStatus.PAYLOAD_TOO_LARGE, "FILE_TOO_LARGE", "File too large", "The file must be at most 5 MiB.");
    }
}
