package org.hmscommunity.common.export;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.LocalDateTime;
import java.util.List;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;

/**
 * Tek sayfalı, gerçek bir Excel dosyası (Office Open XML, .xlsx) üretir; ek kütüphane gerektirmez.
 *
 * <p>Başlık satırı kalın, sabit ve filtrelidir; sütun genişlikleri verilir. {@link LocalDateTime} gerçek tarih hücresi,
 * {@link Number} sayı, diğer değerler metin olur. Metin hiçbir zaman formül hücresi olarak yazılmaz; ayrıca
 * {@code = + - @} ile başlayan metin Excel'in "metin" işaretiyle ({@code quotePrefix}) saklanır, böylece hücre
 * düzenlenince de formüle dönüşmez (formül enjeksiyonu koruması).
 */
public final class XlsxSheet {

    /** @param width karakter cinsinden sütun genişliği */
    public record Column(String title, double width) {
    }

    private static final int STYLE_DEFAULT = 0;
    private static final int STYLE_HEADER = 1;
    private static final int STYLE_DATE = 2;
    private static final int STYLE_QUOTED = 3;
    /** Excel tarih seri numarasının sıfır günü. */
    private static final LocalDateTime EPOCH = LocalDateTime.of(1899, 12, 30, 0, 0);
    /** Excel hücre metni sınırı. */
    private static final int MAX_TEXT = 32_767;

    private XlsxSheet() {
    }

    public static byte[] write(String sheetName, List<Column> columns, List<List<Object>> rows) {
        ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        try (ZipOutputStream zip = new ZipOutputStream(bytes)) {
            entry(zip, "[Content_Types].xml", """
                <?xml version="1.0" encoding="UTF-8" standalone="yes"?>
                <Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">\
                <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>\
                <Default Extension="xml" ContentType="application/xml"/>\
                <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>\
                <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>\
                <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>""");
            entry(zip, "_rels/.rels", """
                <?xml version="1.0" encoding="UTF-8" standalone="yes"?>
                <Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">\
                <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>\
                </Relationships>""");
            entry(zip, "xl/_rels/workbook.xml.rels", """
                <?xml version="1.0" encoding="UTF-8" standalone="yes"?>
                <Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">\
                <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>\
                <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>\
                </Relationships>""");
            entry(zip, "xl/workbook.xml", """
                <?xml version="1.0" encoding="UTF-8" standalone="yes"?>
                <workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" \
                xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">\
                <sheets><sheet name="%s" sheetId="1" r:id="rId1"/></sheets></workbook>""".formatted(escape(sheetName)));
            entry(zip, "xl/styles.xml", """
                <?xml version="1.0" encoding="UTF-8" standalone="yes"?>
                <styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">\
                <numFmts count="1"><numFmt numFmtId="164" formatCode="dd\\ mmm\\ yyyy\\,\\ hh:mm:ss"/></numFmts>\
                <fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font></fonts>\
                <fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>\
                <fill><patternFill patternType="solid"><fgColor rgb="FF0F5F6F"/><bgColor indexed="64"/></patternFill></fill></fills>\
                <borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>\
                <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>\
                <cellXfs count="4"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>\
                <xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/>\
                <xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>\
                <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" quotePrefix="1"/></cellXfs>\
                <cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>""");
            zip.putNextEntry(new ZipEntry("xl/worksheets/sheet1.xml"));
            sheet(zip, columns, rows);
            zip.closeEntry();
        } catch (IOException ex) {
            throw new UncheckedIOException(ex);
        }
        return bytes.toByteArray();
    }

    private static void sheet(ZipOutputStream zip, List<Column> columns, List<List<Object>> rows) throws IOException {
        String range = "A1:" + columnName(columns.size() - 1) + (rows.size() + 1);
        StringBuilder xml = new StringBuilder("""
            <?xml version="1.0" encoding="UTF-8" standalone="yes"?>
            <worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">""")
            .append("<dimension ref=\"").append(range).append("\"/>")
            .append("<sheetViews><sheetView workbookViewId=\"0\"><pane ySplit=\"1\" topLeftCell=\"A2\" activePane=\"bottomLeft\" state=\"frozen\"/>")
            .append("</sheetView></sheetViews><cols>");
        for (int index = 0; index < columns.size(); index++) {
            xml.append("<col min=\"").append(index + 1).append("\" max=\"").append(index + 1).append("\" width=\"")
                .append(columns.get(index).width()).append("\" customWidth=\"1\"/>");
        }
        xml.append("</cols><sheetData>");
        row(xml, 1, columns.stream().<Object>map(Column::title).toList(), STYLE_HEADER);
        for (int index = 0; index < rows.size(); index++) {
            row(xml, index + 2, rows.get(index), STYLE_DEFAULT);
            if (xml.length() > 65_536) {
                zip.write(xml.toString().getBytes(StandardCharsets.UTF_8));
                xml.setLength(0);
            }
        }
        xml.append("</sheetData><autoFilter ref=\"").append(range).append("\"/></worksheet>");
        zip.write(xml.toString().getBytes(StandardCharsets.UTF_8));
    }

    private static void row(StringBuilder xml, int number, List<Object> values, int style) {
        xml.append("<row r=\"").append(number).append("\">");
        for (int index = 0; index < values.size(); index++) {
            Object value = values.get(index);
            String reference = columnName(index) + number;
            if (value == null) {
                continue;
            }
            if (value instanceof LocalDateTime dateTime) {
                xml.append("<c r=\"").append(reference).append("\" s=\"").append(STYLE_DATE).append("\"><v>")
                    .append(Duration.between(EPOCH, dateTime).toSeconds() / 86_400.0).append("</v></c>");
            } else if (value instanceof Number) {
                xml.append("<c r=\"").append(reference).append("\"><v>").append(value).append("</v></c>");
            } else {
                String text = value.toString();
                int cellStyle = style == STYLE_DEFAULT && startsLikeFormula(text) ? STYLE_QUOTED : style;
                xml.append("<c r=\"").append(reference).append("\" s=\"").append(cellStyle).append("\" t=\"inlineStr\"><is><t xml:space=\"preserve\">")
                    .append(escape(text.length() > MAX_TEXT ? text.substring(0, MAX_TEXT) : text)).append("</t></is></c>");
            }
        }
        xml.append("</row>");
    }

    static boolean startsLikeFormula(String text) {
        return !text.isEmpty() && "=+-@\t\r\n".indexOf(text.charAt(0)) >= 0;
    }

    static String columnName(int index) {
        StringBuilder name = new StringBuilder();
        for (int rest = index; rest >= 0; rest = rest / 26 - 1) {
            name.insert(0, (char) ('A' + rest % 26));
        }
        return name.toString();
    }

    /** XML 1.0'da bulunamayan denetim karakterleri atılır. */
    private static String escape(String text) {
        StringBuilder result = new StringBuilder(text.length() + 16);
        text.codePoints().forEach(character -> {
            switch (character) {
                case '&' -> result.append("&amp;");
                case '<' -> result.append("&lt;");
                case '>' -> result.append("&gt;");
                case '"' -> result.append("&quot;");
                default -> {
                    if (character == '\t' || character == '\n' || character == '\r' || (character >= 0x20 && character <= 0xD7FF)
                            || (character >= 0xE000 && character <= 0xFFFD) || character >= 0x10000) {
                        result.appendCodePoint(character);
                    }
                }
            }
        });
        return result.toString();
    }

    private static void entry(ZipOutputStream zip, String name, String content) throws IOException {
        zip.putNextEntry(new ZipEntry(name));
        zip.write(content.getBytes(StandardCharsets.UTF_8));
        zip.closeEntry();
    }
}
