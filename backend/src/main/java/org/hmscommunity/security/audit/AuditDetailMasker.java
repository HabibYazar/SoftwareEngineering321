package org.hmscommunity.security.audit;

import com.fasterxml.jackson.databind.JsonNode;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import java.util.regex.Pattern;

/**
 * Bir denetim olayının {@code details} alanını ekranda ve dışa aktarmada gösterilebilir hale getirir.
 *
 * <p>Parola, token ve oturum bilgisi hiçbir zaman gösterilmez. Hasta ve klinik kayıtların değerleri gizlenir; yalnızca
 * hangi alanın değiştiği görünür. Personelin telefon ve e-postası da gizlenir. Kaydın kendisi değişmez.
 */
final class AuditDetailMasker {

    private static final Pattern SECRET = Pattern.compile("password|token|secret|session|hash|credential", Pattern.CASE_INSENSITIVE);
    private static final Pattern PERSONAL = Pattern.compile("phone|email|national_?id|address|birth", Pattern.CASE_INSENSITIVE);
    /** Bu kayıt türlerinde yalnızca {@link #CLINICAL_VISIBLE} değerleri gösterilir. */
    private static final Set<String> CLINICAL = Set.of("PATIENT", "PATIENT_RELATIVE", "APPOINTMENT", "MEDICAL_RECORD",
        "MEDICAL_HISTORY_ENTRY", "PATIENT_ALLERGY", "ENCOUNTER", "CLINICAL_NOTE", "PATIENT_MEDICATION", "MEDICAL_REPORT",
        "LAB_REQUEST", "ADMISSION");
    private static final Set<String> CLINICAL_VISIBLE = Set.of("status", "starts_at", "ends_at", "started_at", "completed_at",
        "admitted_at", "discharged_at", "version", "physician_id", "patientId", "patient_id");

    private AuditDetailMasker() {
    }

    /** @param masked değer gizlendiyse {@code before} ve {@code after} boştur */
    public record Change(String field, String before, String after, boolean masked) {
    }

    /** @param fields değeri kaydedilmeyen, yalnızca adı bilinen alanlar (yeni veya silinen kayıt) */
    public record Details(List<Change> changes, List<String> fields, List<Information> information) {
    }

    public record Information(String name, String value, boolean masked) {
    }

    static Details describe(String entityType, JsonNode details) {
        List<Change> changes = new ArrayList<>();
        List<String> fields = new ArrayList<>();
        List<Information> information = new ArrayList<>();
        if (details != null && details.isObject()) {
            details.fields().forEachRemaining(entry -> {
                JsonNode value = entry.getValue();
                switch (entry.getKey()) {
                    case "changes" -> value.fields().forEachRemaining(change -> changes.add(change(entityType, change.getKey(),
                        change.getValue().path(0), change.getValue().path(1))));
                    case "deleted" -> value.fields().forEachRemaining(change -> changes.add(change(entityType, change.getKey(),
                        change.getValue(), null)));
                    case "fields" -> value.forEach(field -> fields.add(field.asText()));
                    default -> {
                        boolean masked = hidden(entityType, entry.getKey());
                        information.add(new Information(entry.getKey(), masked ? null : text(value), masked));
                    }
                }
            });
        }
        return new Details(List.copyOf(changes), List.copyOf(fields), List.copyOf(information));
    }

    private static Change change(String entityType, String field, JsonNode before, JsonNode after) {
        boolean masked = hidden(entityType, field);
        return new Change(field, masked ? null : text(before), masked ? null : text(after), masked);
    }

    private static boolean hidden(String entityType, String field) {
        return SECRET.matcher(field).find() || PERSONAL.matcher(field).find()
            || (entityType != null && CLINICAL.contains(entityType) && !CLINICAL_VISIBLE.contains(field));
    }

    private static String text(JsonNode value) {
        return value == null || value.isNull() || value.isMissingNode() ? null : value.isValueNode() ? value.asText() : value.toString();
    }

    /** Dışa aktarmadaki tek satırlık özet. */
    static String summary(Details details) {
        List<String> parts = new ArrayList<>();
        details.changes().forEach(change -> parts.add(change.field() + ": "
            + (change.masked() ? "hidden" : value(change.before()) + " -> " + value(change.after()))));
        if (!details.fields().isEmpty()) {
            parts.add("fields: " + String.join(", ", details.fields()));
        }
        details.information().forEach(item -> parts.add(item.name() + ": " + (item.masked() ? "hidden" : value(item.value()))));
        return String.join("; ", parts);
    }

    private static String value(String text) {
        return text == null ? "empty" : text;
    }
}
