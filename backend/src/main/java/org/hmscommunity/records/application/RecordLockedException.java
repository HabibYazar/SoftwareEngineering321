package org.hmscommunity.records.application;

import org.hmscommunity.common.web.ApiException;
import org.springframework.http.HttpStatus;

/** Muayene sürmediği (tamamlandığı) için not salt okunurdur. */
public class RecordLockedException extends ApiException {

    public RecordLockedException() {
        super(HttpStatus.CONFLICT, "RECORD_LOCKED", "Record locked",
            "The examination is not active, so its note is read-only.");
    }
}
