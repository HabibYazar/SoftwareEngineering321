package org.hmscommunity.security.accounts;

import org.hmscommunity.common.web.ApiException;
import org.springframework.http.HttpStatus;

/** İstenen personel hesabı bulunamadı (HTTP 404). */
public class StaffAccountNotFoundException extends ApiException {

    public StaffAccountNotFoundException() {
        super(HttpStatus.NOT_FOUND, "STAFF_ACCOUNT_NOT_FOUND", "Staff account not found", "No staff account exists with this id.");
    }
}
