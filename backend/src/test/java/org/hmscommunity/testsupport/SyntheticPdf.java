package org.hmscommunity.testsupport;

import java.nio.charset.StandardCharsets;

/** Testler için tamamen sentetik, en küçük geçerli PDF belgeleri. */
public final class SyntheticPdf {

    private SyntheticPdf() {
    }

    public static byte[] minimal() {
        return withObject("");
    }

    /** Belgeye verilen ham nesneyi ekler (ör. etkin içerik denemeleri için). */
    public static byte[] withObject(String extraObject) {
        String body = "%PDF-1.4\n"
            + "1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n"
            + "2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n"
            + "3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] >> endobj\n"
            + extraObject + "\n";
        return (body + "xref\n0 1\n0000000000 65535 f \ntrailer << /Root 1 0 R /Size 4 >>\nstartxref\n"
            + body.length() + "\n%%EOF\n").getBytes(StandardCharsets.ISO_8859_1);
    }

    /** PDF yorumuyla doldurulmuş, tam olarak istenen boyutta geçerli belge. */
    public static byte[] ofSize(int size) {
        int padding = size - withObject("%").length;
        byte[] document = withObject("%" + "x".repeat(padding));
        // Dolgu, startxref değerinin basamak sayısını artırır; fazlalık dolgudan düşülür.
        padding -= document.length - size;
        return withObject("%" + "x".repeat(padding));
    }
}
