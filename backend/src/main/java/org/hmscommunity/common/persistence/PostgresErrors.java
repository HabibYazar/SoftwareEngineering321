package org.hmscommunity.common.persistence;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import org.hmscommunity.common.web.ApiException;
import org.hmscommunity.common.web.FieldViolation;
import org.hmscommunity.common.web.PermissionDeniedException;
import org.hmscommunity.common.web.RequestValidationException;
import org.postgresql.util.PSQLException;
import org.postgresql.util.ServerErrorMessage;
import org.springframework.http.HttpStatus;

/**
 * Data iş akışının SQLSTATE hata sözleşmesini ({@code docs/database/README.md} §4) HTTP sözleşmesine çevirir.
 *
 * <p>Eşleme: {@code HV001} → 400 (alan hataları DETAIL JSON'undan), {@code 23505}/{@code 23503} → 409,
 * {@code HA403} → 403. {@code HA401} (aktör bağlamı eksik) istemci hatası değil backend hatası olduğundan
 * çevrilmez ve HTTP 500 olarak kalır. Modüle özgü durumlar (ör. çakışan ulusal kimlik numarası) adaptörde,
 * bu genel çeviriden önce ele alınır. Hata yanıtlarına reddedilen değerler hiçbir zaman eklenmez.
 */
public final class PostgresErrors {

    public static final String VALIDATION_FAILED = "HV001";
    public static final String UNIQUE_VIOLATION = "23505";
    public static final String FOREIGN_KEY_VIOLATION = "23503";
    public static final String PERMISSION_DENIED = "HA403";
    /** V6: randevunun durumu işleme izin vermiyor. */
    public static final String APPOINTMENT_STATE_CONFLICT = "HB001";
    public static final String PHYSICIAN_NOT_BOOKABLE = "HB002";
    public static final String APPOINTMENT_IN_PAST = "HB003";
    public static final String OUTSIDE_WORKING_HOURS = "HB004";
    /** V8: muayenenin veya randevunun durumu işleme izin vermiyor (US-15). */
    public static final String ENCOUNTER_STATE_CONFLICT = "HB005";
    /** V7: tıbbi kayıt artık değiştirilemez. */
    public static final String RECORD_LOCKED = "HC001";
    /** V6: işlemi yalnızca randevunun doktoru yapabilir. */
    public static final String NOT_ASSIGNED_PHYSICIAN = "HC002";
    /** V1 (US-05): son aktif yönetici devre dışı bırakılamaz, silinemez, rolünü kaybedemez. */
    public static final String LAST_ADMINISTRATOR = "HS001";
    /** V1 (US-05): yönetici kendi hesabını devre dışı bırakamaz veya silemez. */
    public static final String SELF_DEACTIVATION = "HS002";
    /** V1 (US-05): departmana yalnızca hekim ve yalnızca aktif departman atanabilir. */
    public static final String DOCTOR_ASSIGNMENT_CONFLICT = "HS004";
    /** V1 (US-05): yönetici rolünün izinleri kaldırılamaz. */
    public static final String ADMINISTRATOR_PERMISSIONS_LOCKED = "HS005";
    /** V14: hekimin aynı gündeki çalışma saatleri çakışamaz. */
    public static final String WORKING_HOURS_OVERLAP = "HB006";
    /** V16: laboratuvar isteğinin durumu işleme izin vermiyor (sonuç zaten girilmiş). */
    public static final String LAB_REQUEST_STATE_CONFLICT = "HB007";
    /** V18/V19: yatak müsait değil veya servisi kullanımda değil. */
    public static final String BED_NOT_AVAILABLE = "HB008";
    /** V18: hasta zaten yatıyor ya da yatış taburcu ile kapanmış. */
    public static final String ADMISSION_STATE_CONFLICT = "HB009";
    /** V19: yatağın durumu işleme izin vermiyor (dolu yatak yalnızca taburcuyla boşalır). */
    public static final String BED_STATUS_CONFLICT = "HB010";
    /** V20: hekimin vardiyaları çakışamaz (katalogda 400). */
    public static final String SHIFT_OVERLAP = "HB011";
    /** V20: vardiya yalnızca hekim kategorisindeki personele yazılır (katalogda 400). */
    public static final String SHIFT_STAFF_NOT_PHYSICIAN = "HB012";

    /** V22: yatak yalnızca kendi servisinin odasına yerleştirilebilir. */
    public static final String MAP_PLACEMENT_CONFLICT = "HB013";

    private static final ObjectMapper JSON = new ObjectMapper();
    private static final TypeReference<List<Map<String, Object>>> FIELD_ERRORS = new TypeReference<>() {
    };

    /** Veritabanının {@code hms_field_errors} çıktısındaki tek bir alan hatası. */
    public record DatabaseFieldError(String field, String column, String error, String messageEn) {
    }

    private PostgresErrors() {
    }

    /** İstisna zincirindeki PostgreSQL sunucu hatası (SQLSTATE, DETAIL, kısıt adı vb.). */
    public static Optional<ServerErrorMessage> serverError(Throwable failure) {
        for (Throwable cause = failure; cause != null; cause = cause.getCause()) {
            if (cause instanceof PSQLException psql && psql.getServerErrorMessage() != null) {
                return Optional.of(psql.getServerErrorMessage());
            }
        }
        return Optional.empty();
    }

    public static boolean hasSqlState(Throwable failure, String sqlState) {
        return serverError(failure).map(ServerErrorMessage::getSQLState).filter(sqlState::equals).isPresent();
    }

    /** Hata, adı verilen UNIQUE kısıtının veya indeksin ihlali mi? */
    public static boolean violates(Throwable failure, String constraint) {
        return serverError(failure)
            .filter(message -> UNIQUE_VIOLATION.equals(message.getSQLState())
                && constraint.equals(message.getConstraint()))
            .isPresent();
    }

    /** {@code HV001} hatasının DETAIL alanındaki JSON listesini okur; okunamazsa boş liste döner. */
    public static List<DatabaseFieldError> fieldErrors(ServerErrorMessage message) {
        if (message.getDetail() == null) {
            return List.of();
        }
        try {
            return JSON.readValue(message.getDetail(), FIELD_ERRORS).stream()
                .map(error -> new DatabaseFieldError(text(error, "field"), text(error, "column"),
                    text(error, "error"), text(error, "messageEn")))
                .toList();
        } catch (Exception unreadableDetail) {
            return List.of();
        }
    }

    /**
     * Genel çeviri. Sözleşmede karşılığı olan bir SQLSTATE ise {@link ApiException} döndürür;
     * değilse boş döner ve çağıran özgün istisnayı yeniden fırlatır.
     */
    public static Optional<ApiException> translate(Throwable failure) {
        Optional<ServerErrorMessage> error = serverError(failure);
        if (error.isEmpty()) {
            return Optional.empty();
        }
        ServerErrorMessage message = error.get();
        return Optional.ofNullable(switch (String.valueOf(message.getSQLState())) {
            case VALIDATION_FAILED -> new RequestValidationException(fieldErrors(message).stream()
                .map(field -> new FieldViolation(field.field(), field.error(), field.messageEn()))
                .toList());
            case UNIQUE_VIOLATION, FOREIGN_KEY_VIOLATION -> new ApiException(HttpStatus.CONFLICT, "CONFLICT",
                "Conflict", "The request conflicts with the current state of another record.");
            case APPOINTMENT_STATE_CONFLICT -> new ApiException(HttpStatus.CONFLICT, "APPOINTMENT_STATE_CONFLICT",
                "Appointment state conflict", "The appointment status does not allow this operation.");
            case ENCOUNTER_STATE_CONFLICT -> new ApiException(HttpStatus.CONFLICT, "ENCOUNTER_STATE_CONFLICT",
                "Encounter state conflict", "The encounter or appointment status does not allow this operation.");
            case LAB_REQUEST_STATE_CONFLICT -> new ApiException(HttpStatus.CONFLICT, "LAB_REQUEST_STATE_CONFLICT",
                "Laboratory request state conflict", "The laboratory request status does not allow this operation.");
            case RECORD_LOCKED -> new ApiException(HttpStatus.CONFLICT, "RECORD_LOCKED", "Record locked",
                "This medical record can no longer be changed.");
            case APPOINTMENT_IN_PAST -> new RequestValidationException(List.of(
                new FieldViolation("startsAt", "InPast", "must be in the future")));
            case OUTSIDE_WORKING_HOURS -> new RequestValidationException(List.of(
                new FieldViolation("startsAt", "OutsideWorkingHours", "must be within the clinician's working hours")));
            case LAST_ADMINISTRATOR -> new ApiException(HttpStatus.CONFLICT, "LAST_ADMINISTRATOR", "Last administrator",
                "At least one active administrator is required.");
            case SELF_DEACTIVATION -> new ApiException(HttpStatus.CONFLICT, "SELF_DEACTIVATION", "Own account",
                "Administrators cannot deactivate or delete their own account.");
            case DOCTOR_ASSIGNMENT_CONFLICT -> new ApiException(HttpStatus.CONFLICT, "DOCTOR_ASSIGNMENT_CONFLICT",
                "Assignment not allowed", "Only Physician or Doctor staff can be assigned, and only to an active department.");
            case BED_NOT_AVAILABLE -> new ApiException(HttpStatus.CONFLICT, "BED_NOT_AVAILABLE", "Bed not available",
                "The bed is not available or its ward is not in use.");
            case ADMISSION_STATE_CONFLICT -> new ApiException(HttpStatus.CONFLICT, "ADMISSION_STATE_CONFLICT",
                "Admission state conflict", "The patient is already admitted, or this admission has already ended.");
            case BED_STATUS_CONFLICT -> new ApiException(HttpStatus.CONFLICT, "BED_STATUS_CONFLICT", "Bed status conflict",
                "The bed status does not allow this operation. A bed with an admitted patient is freed only by discharge.");
            case SHIFT_OVERLAP -> new ApiException(HttpStatus.BAD_REQUEST, "SHIFT_OVERLAP", "Shift overlap",
                "A physician's shifts must not overlap.");
            case SHIFT_STAFF_NOT_PHYSICIAN -> new ApiException(HttpStatus.BAD_REQUEST, "SHIFT_STAFF_NOT_PHYSICIAN",
                "Not a physician", "Shifts and on-call duty can only be assigned to Physician or Doctor staff.");
            case MAP_PLACEMENT_CONFLICT -> new ApiException(HttpStatus.CONFLICT, "MAP_PLACEMENT_CONFLICT", "Placement conflict",
                "A bed can only be placed in a room of its own ward.");
            case ADMINISTRATOR_PERMISSIONS_LOCKED -> new ApiException(HttpStatus.CONFLICT,
                "ADMINISTRATOR_PERMISSIONS_LOCKED", "Administrator permissions locked",
                "Administrators always hold every permission.");
            case WORKING_HOURS_OVERLAP -> new RequestValidationException(List.of(
                new FieldViolation("ranges", "Overlap", "working hours on the same day must not overlap")));
            // #334: the permission code (HA403 DETAIL) or the reason goes only to the audit log, never to the client.
            case PERMISSION_DENIED -> new PermissionDeniedException(permissionCode(message.getDetail()), null);
            case NOT_ASSIGNED_PHYSICIAN -> new PermissionDeniedException(null, "NOT_ASSIGNED_PHYSICIAN");
            default -> null;
        });
    }

    private static String permissionCode(String detail) {
        return detail != null && detail.matches("^[A-Z][A-Z0-9_]{0,63}$") ? detail : null;
    }

    private static String text(Map<String, Object> values, String key) {
        Object value = values.get(key);
        return value == null ? null : value.toString();
    }
}
