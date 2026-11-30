package org.hmscommunity.common.web;

import org.springframework.http.HttpStatus;

/** İyimser kilit: kayıt, istemcinin okuduğu sürümden sonra değişmiş. İstemci yeniden okuyup tekrar denemelidir. */
public class ConcurrentUpdateException extends ApiException {

    public ConcurrentUpdateException() {
        super(HttpStatus.CONFLICT, "CONCURRENT_UPDATE", "Concurrent update",
            "The record was changed by someone else. Reload it and try again.");
    }
}
