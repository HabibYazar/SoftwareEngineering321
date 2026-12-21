package org.hmscommunity.common.export;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.ByteArrayInputStream;
import java.time.LocalDateTime;
import java.util.Arrays;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.zip.ZipInputStream;
import javax.xml.parsers.DocumentBuilderFactory;
import org.hmscommunity.common.export.XlsxSheet.Column;
import org.junit.jupiter.api.Test;
import org.w3c.dom.Document;
import org.w3c.dom.Element;

class XlsxSheetTest {

    private static Map<String, Document> open(byte[] workbook) throws Exception {
        Map<String, Document> parts = new HashMap<>();
        try (ZipInputStream zip = new ZipInputStream(new ByteArrayInputStream(workbook))) {
            for (var entry = zip.getNextEntry(); entry != null; entry = zip.getNextEntry()) {
                parts.put(entry.getName(), DocumentBuilderFactory.newInstance().newDocumentBuilder()
                    .parse(new ByteArrayInputStream(zip.readAllBytes())));
            }
        }
        return parts;
    }

    @Test
    void writesAWellFormedWorkbookWithTypedCells() throws Exception {
        byte[] workbook = XlsxSheet.write("Audit & Log", List.of(new Column("Name", 20), new Column("Time", 25), new Column("Count", 8)),
            List.of(Arrays.asList("Ünal <test>\u0001", LocalDateTime.of(2026, 12, 21, 12, 0), 7L), Arrays.asList("=1+1", null, null)));

        Map<String, Document> parts = open(workbook);
        assertThat(parts).containsKeys("[Content_Types].xml", "_rels/.rels", "xl/workbook.xml", "xl/_rels/workbook.xml.rels",
            "xl/styles.xml", "xl/worksheets/sheet1.xml");
        Document sheet = parts.get("xl/worksheets/sheet1.xml");
        assertThat(sheet.getElementsByTagName("row").getLength()).isEqualTo(3);
        assertThat(((Element) sheet.getElementsByTagName("col").item(1)).getAttribute("width")).isEqualTo("25.0");
        assertThat(cell(sheet, "A2").getTextContent()).isEqualTo("Ünal <test>");
        assertThat(cell(sheet, "B2").getTextContent()).isEqualTo("46377.5");
        assertThat(cell(sheet, "B2").getAttribute("s")).isEqualTo("2");
        assertThat(cell(sheet, "C2").getTextContent()).isEqualTo("7");
        assertThat(((Element) sheet.getElementsByTagName("autoFilter").item(0)).getAttribute("ref")).isEqualTo("A1:C3");
    }

    @Test
    void textThatLooksLikeAFormulaStaysText() throws Exception {
        List<List<Object>> rows = List.of(List.of("=HYPERLINK(\"http://x\")"), List.of("+1"), List.of("-1"), List.of("@SUM(A1)"), List.of("plain"));

        Document sheet = open(XlsxSheet.write("S", List.of(new Column("Text", 10)), rows)).get("xl/worksheets/sheet1.xml");

        assertThat(sheet.getElementsByTagName("f").getLength()).as("no formula cells").isZero();
        for (int row = 2; row <= 5; row++) {
            assertThat(cell(sheet, "A" + row).getAttribute("t")).isEqualTo("inlineStr");
            assertThat(cell(sheet, "A" + row).getAttribute("s")).as("quotePrefix style").isEqualTo("3");
        }
        assertThat(cell(sheet, "A6").getAttribute("s")).isEqualTo("0");
    }

    @Test
    void columnNamesContinueAfterZ() {
        assertThat(List.of(XlsxSheet.columnName(0), XlsxSheet.columnName(25), XlsxSheet.columnName(26), XlsxSheet.columnName(701),
            XlsxSheet.columnName(702))).containsExactly("A", "Z", "AA", "ZZ", "AAA");
    }

    private static Element cell(Document sheet, String reference) {
        var cells = sheet.getElementsByTagName("c");
        for (int index = 0; index < cells.getLength(); index++) {
            if (reference.equals(((Element) cells.item(index)).getAttribute("r"))) {
                return (Element) cells.item(index);
            }
        }
        throw new AssertionError("No cell " + reference);
    }
}
