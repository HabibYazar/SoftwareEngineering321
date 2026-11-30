package org.hmscommunity.records.application;

import java.nio.charset.StandardCharsets;
import java.text.Normalizer;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.regex.MatchResult;
import java.util.regex.Pattern;
import org.hmscommunity.common.web.FieldViolation;

/**
 * Yüklenen PDF'ler için kabul kuralları (docs/adr/0005-medical-report-storage.md).
 *
 * <p>Tür bilgisi ve dosya adı istemciden geldiği için tek başına yeterli sayılmaz; içerik de denetlenir. Etkin
 * içerik (JavaScript, program çalıştırma, gömülü dosya vb.) ve denetlenemeyen içerik (şifreli belge, sıkıştırılmış
 * nesne akışı) reddedilir. Denetim ihtiyatlıdır ve bir zararlı yazılım tarayıcısının yerini tutmaz.
 */
final class PdfPolicy {

    static final int MAX_SIZE = 5 * 1024 * 1024;
    private static final int MAX_NAME_LENGTH = 150;
    private static final int TRAILER_WINDOW = 1024;

    private static final Pattern HEADER = Pattern.compile("^%PDF-(1\\.[0-7]|2\\.0)[\\r\\n %]");
    /** PDF adlarında karakterler #xx biçiminde gizlenebilir (ör. /J#53); denetimden önce çözülür. */
    private static final Pattern ESCAPED_CHARACTER = Pattern.compile("#([0-9A-Fa-f]{2})");
    private static final Pattern FORBIDDEN = Pattern.compile("/(JavaScript|JS|Launch|EmbeddedFiles?|RichMedia|XFA|AA"
        + "|SubmitForm|ImportData|GoToR|GoToE|Rendition|Movie|Sound|Encrypt|ObjStm)(?=[\\x00\\s()<>\\[\\]{}/%]|$)");

    private PdfPolicy() {
    }

    static List<FieldViolation> check(UploadedFile file) {
        byte[] content = file.content();
        if (content.length > MAX_SIZE) {
            throw new FileTooLargeException();
        }
        List<FieldViolation> violations = new ArrayList<>();
        if (!"application/pdf".equals(mediaType(file.contentType()))
                || !safeName(file.fileName()).toLowerCase(Locale.ROOT).endsWith(".pdf")) {
            violations.add(violation("UnsupportedFileType", "must be a PDF file (application/pdf, .pdf)"));
        }
        String text = new String(content, StandardCharsets.ISO_8859_1);
        if (!HEADER.matcher(text).find()
                || !text.substring(Math.max(0, text.length() - TRAILER_WINDOW)).contains("%%EOF")) {
            violations.add(violation("InvalidPdf", "must be a complete PDF document"));
        } else if (FORBIDDEN.matcher(decodeNames(text)).find()) {
            violations.add(violation("ForbiddenContent",
                "must not contain active, embedded, encrypted or compressed-object content"));
        }
        return violations;
    }

    /** Yalnızca gösterim adı: yol parçaları, denetim karakterleri ve dosya sistemlerinde özel anlamlı karakterler atılır. */
    static String safeName(String original) {
        String name = original == null ? "" : Normalizer.normalize(original, Normalizer.Form.NFC);
        name = name.substring(Math.max(name.lastIndexOf('/'), name.lastIndexOf('\\')) + 1);
        name = name.replaceAll("[^\\p{L}\\p{N} ._()-]", "_").strip();
        if (name.length() > MAX_NAME_LENGTH) {
            name = name.substring(name.length() - MAX_NAME_LENGTH).strip();
        }
        return name.isEmpty() || name.startsWith(".") ? "report" + (name.isEmpty() ? ".pdf" : name) : name;
    }

    private static String mediaType(String contentType) {
        return contentType == null ? "" : contentType.split(";", 2)[0].strip().toLowerCase(Locale.ROOT);
    }

    private static String decodeNames(String text) {
        return ESCAPED_CHARACTER.matcher(text).replaceAll((MatchResult match) ->
            java.util.regex.Matcher.quoteReplacement(String.valueOf((char) Integer.parseInt(match.group(1), 16))));
    }

    private static FieldViolation violation(String code, String message) {
        return new FieldViolation("file", code, message);
    }
}
