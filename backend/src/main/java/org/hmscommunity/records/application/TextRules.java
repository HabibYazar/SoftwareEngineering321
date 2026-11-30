package org.hmscommunity.records.application;

import java.text.Normalizer;
import java.util.List;
import org.hmscommunity.common.web.FieldViolation;

/**
 * Serbest metin alanlarının ortak kuralları: baştaki/sondaki boşluklar temizlenir, Unicode NFC'ye getirilir,
 * uzunluk sınırlanır ve (satır sonu ile sekme dışındaki) kontrol karakterleri reddedilir. Reddedilen değer
 * hata mesajına eklenmez.
 */
final class TextRules {

    private TextRules() {
    }

    /** Zorunlu alan; hata varsa listeye eklenir ve normalleştirilmiş değer döner. */
    static String required(String field, String value, int maxLength, List<FieldViolation> violations) {
        String text = optional(field, value, maxLength, violations);
        if (text == null) {
            violations.add(new FieldViolation(field, "NotBlank", "must not be blank"));
        }
        return text;
    }

    /** İsteğe bağlı alan; boş değer {@code null} sayılır. */
    static String optional(String field, String value, int maxLength, List<FieldViolation> violations) {
        if (value == null || value.isBlank()) {
            return null;
        }
        String text = Normalizer.normalize(value.strip(), Normalizer.Form.NFC);
        if (text.length() > maxLength) {
            violations.add(new FieldViolation(field, "Size", "size must be between 1 and " + maxLength));
        }
        if (text.chars().anyMatch(c -> Character.isISOControl(c) && c != '\n' && c != '\r' && c != '\t')) {
            violations.add(new FieldViolation(field, "Pattern", "must not contain control characters"));
        }
        return text;
    }
}
