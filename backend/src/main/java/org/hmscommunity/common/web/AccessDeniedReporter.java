package org.hmscommunity.common.web;

/**
 * US-03 (#334): told about every HTTP 403 answered to a request. The security module records it in the audit log;
 * this port keeps {@code common.web} free of security dependencies.
 */
public interface AccessDeniedReporter {

    /**
     * @param missingPermission permission code the request lacked, when known
     * @param reason machine-readable cause when it is not a missing permission (e.g. NOT_ASSIGNED_PHYSICIAN), or null
     */
    void denied(String missingPermission, String reason);
}
