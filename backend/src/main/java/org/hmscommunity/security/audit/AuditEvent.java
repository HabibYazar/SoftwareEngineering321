package org.hmscommunity.security.audit;

import java.time.Instant;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;
import org.hmscommunity.security.AuthenticatedStaff;

/**
 * Değiştirilemez (immutable) tek bir denetim olayı.
 *
 * <p>İçerik kuralları: parola, parola özeti, ham veya özetlenmiş token ve tıbbi içerik ASLA yer almaz.
 * {@code details} yalnızca sabit, makine tarafından okunabilir kodlar içerir (serbest metin içermez).
 * Kalıcı depo kendi kimliğini ve zaman damgasını atar; buradaki {@code id} ve {@code occurredAt}
 * yalnızca uygulama içi izleme içindir.
 *
 * @param actor işlemi yapan personel (hesap ve oturum veritabanı bağlamına aktarılır)
 * @param resourceId ilgili kaydın kimliği; yalnızca {@link AuditAction#PERMISSION_DENIED} için boş olabilir
 * @param result {@code audit_log.result}: SUCCESS veya DENIED (#334)
 */
public record AuditEvent(
    UUID id,
    Instant occurredAt,
    AuditAction action,
    AuthenticatedStaff actor,
    AuditResourceType resourceType,
    UUID resourceId,
    Map<String, String> details,
    Result result) {

    /** {@code audit_results} codes the backend writes. */
    public enum Result {
        SUCCESS,
        DENIED
    }

    public AuditEvent {
        Objects.requireNonNull(id, "id");
        Objects.requireNonNull(occurredAt, "occurredAt");
        Objects.requireNonNull(action, "action");
        Objects.requireNonNull(actor, "actor");
        Objects.requireNonNull(result, "result");
        if (action != AuditAction.PERMISSION_DENIED) {
            Objects.requireNonNull(resourceType, "resourceType");
            Objects.requireNonNull(resourceId, "resourceId");
        }
        details = Map.copyOf(details);
    }

    public AuditEvent(UUID id, Instant occurredAt, AuditAction action, AuthenticatedStaff actor,
            AuditResourceType resourceType, UUID resourceId, Map<String, String> details) {
        this(id, occurredAt, action, actor, resourceType, resourceId, details, Result.SUCCESS);
    }
}
