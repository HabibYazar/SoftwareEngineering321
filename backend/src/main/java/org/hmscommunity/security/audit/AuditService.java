package org.hmscommunity.security.audit;

import java.time.Clock;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;
import org.hmscommunity.security.AuthenticatedStaff;
import org.springframework.stereotype.Service;

/**
 * Modüllerin uygulama düzeyinde denetim olayı üretmek için kullandığı giriş noktası (US-03 / #145).
 *
 * <p>Yalnızca veritabanının kendiliğinden kaydedemediği olaylar burada üretilir: kayıt okuma (görüntüleme).
 * Giriş/çıkış ve veri değişiklikleri (oluşturma, önceki/sonraki değerlerle güncelleme, silme) şemadaki
 * fonksiyon ve tetikleyiciler tarafından aynı işlemde kaydedildiği için burada tekrar edilmez
 * (bkz. {@link AuditAction}). Depoya yazılamazsa istisna çağırana iletilir.
 */
@Service
public class AuditService {

    /** Hasta/EMR kaydının hangi yolla görüntülendiği. */
    public enum AccessChannel {
        RECORD,
        SEARCH_RESULT,
        /** US-14: doktorun günlük programında hasta adının görünmesi. */
        SCHEDULE,
        /** US-23 (#299): açık yatış listesinde hasta adının görünmesi. */
        ADMISSIONS,
        /** US-20 (#153): bekleyen laboratuvar isteklerinde hasta adının görünmesi. */
        LAB_WORKLIST
    }

    /** EMR'nin hangi bölümünün görüntülendiği. */
    public enum MedicalRecordSection {
        HISTORY,
        EXAMINATIONS,
        CLINICAL_NOTE,
        MEDICATIONS,
        REPORTS,
        REPORT,
        REPORT_FILE,
        /** US-19/US-21 (#153): bir muayenenin laboratuvar istek ve sonuçları. */
        LAB_RESULTS
    }

    private final AuditEventStore store;
    private final Clock clock;

    public AuditService(AuditEventStore store, Clock clock) {
        this.store = store;
        this.clock = clock;
    }

    /** Hasta kaydı görüntüleme (US-03). Kaydın içeriği değil, yalnızca kimliği kaydedilir. */
    public void patientRecordViewed(AuthenticatedStaff actor, UUID patientId, AccessChannel channel) {
        append(actor, AuditResourceType.PATIENT, patientId, Map.of("accessChannel", channel.name()));
    }

    /**
     * Elektronik tıbbi kayıt (EMR) görüntüleme (US-03). Tıbbi içerik kaydedilmez; yalnızca kayıt ve
     * hasta kimliği ile bölüm tutulur. Tüm EMR uç noktaları (US-17.x/US-18) bu metodu çağırmalıdır.
     */
    public void medicalRecordViewed(AuthenticatedStaff actor, UUID recordId, UUID patientId,
            MedicalRecordSection section) {
        append(actor, AuditResourceType.MEDICAL_RECORD, recordId, Map.of("patientId", patientId.toString(),
            "accessChannel", AccessChannel.RECORD.name(), "section", section.name()));
    }

    /**
     * US-03 (#334): an HTTP 403 answered to a signed-in user. Details are fixed codes only: method, path without
     * query string, and the missing permission or reason when known; never a body, password, token or patient data.
     * Written in its own transaction so it stays when the denied work is rolled back.
     */
    public void permissionDenied(AuthenticatedStaff actor, String method, String path, String missingPermission,
            String reason) {
        Objects.requireNonNull(actor, "Audited operations require an authenticated actor");
        Map<String, String> details = new java.util.LinkedHashMap<>();
        details.put("method", method);
        details.put("path", path);
        if (missingPermission != null) {
            details.put("missingPermission", missingPermission);
        }
        if (reason != null) {
            details.put("reason", reason);
        }
        store.appendIndependently(new AuditEvent(UUID.randomUUID(), clock.instant(), AuditAction.PERMISSION_DENIED, actor,
            null, null, details, AuditEvent.Result.DENIED));
    }

    private void append(AuthenticatedStaff actor, AuditResourceType type, UUID resourceId,
            Map<String, String> details) {
        Objects.requireNonNull(actor, "Audited operations require an authenticated actor");
        store.append(new AuditEvent(UUID.randomUUID(), clock.instant(), AuditAction.VIEW, actor, type, resourceId,
            details));
    }
}
