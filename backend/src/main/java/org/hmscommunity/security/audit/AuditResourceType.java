package org.hmscommunity.security.audit;

/**
 * Denetim kaydının ilgili olduğu kayıt türü; değerler {@code audit_entity_types.code} ile aynıdır.
 */
public enum AuditResourceType {
    PATIENT,
    /** Elektronik tıbbi kayıt (V7 migration'ı). */
    MEDICAL_RECORD
}
