package org.hmscommunity.records.application;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.nio.charset.StandardCharsets;
import java.util.List;
import org.hmscommunity.common.web.FieldViolation;
import org.hmscommunity.testsupport.SyntheticPdf;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;

/** US-17.3 (#133): yüklenen PDF dosyalarının güvenlik denetimi. */
class PdfPolicyTest {

    private static List<String> check(String name, String type, byte[] content) {
        return PdfPolicy.check(new UploadedFile(name, type, content)).stream().map(FieldViolation::code).toList();
    }

    private static List<String> check(byte[] content) {
        return check("rapor.pdf", "application/pdf", content);
    }

    @Test
    void acceptsAPlainPdf() {
        assertThat(check(SyntheticPdf.minimal())).isEmpty();
        assertThat(check("RAPOR.PDF", "Application/PDF; charset=binary", SyntheticPdf.minimal())).isEmpty();
    }

    @Test
    void acceptsExactlyTheMaximumSizeAndRejectsOneByteMore() {
        assertThat(SyntheticPdf.ofSize(PdfPolicy.MAX_SIZE)).hasSize(PdfPolicy.MAX_SIZE);
        assertThat(check(SyntheticPdf.ofSize(PdfPolicy.MAX_SIZE))).isEmpty();
        assertThatThrownBy(() -> check(SyntheticPdf.ofSize(PdfPolicy.MAX_SIZE + 1))).isInstanceOf(FileTooLargeException.class);
    }

    @ParameterizedTest
    @CsvSource(nullValues = "null", value = {
        "rapor.pdf, text/html", "rapor.pdf, null", "rapor.exe, application/pdf", "rapor.pdf.exe, application/pdf",
        "rapor, application/pdf"})
    void rejectsOtherDeclaredTypes(String name, String type) {
        assertThat(check(name, type, SyntheticPdf.minimal())).containsExactly("UnsupportedFileType");
    }

    @ParameterizedTest
    @ValueSource(strings = {"", "%PDF", "<html><script>alert(1)</script></html>", "MZ sentetik", " %PDF-1.4\n%%EOF",
        "%PDF-1.4\nsonu yok", "%PDF-9.9\n%%EOF", "GIF89a%PDF-1.4\n%%EOF"})
    void rejectsContentThatIsNotACompletePdf(String content) {
        assertThat(check(content.getBytes(StandardCharsets.ISO_8859_1))).containsExactly("InvalidPdf");
    }

    @Test
    void rejectsATrailerThatIsFollowedByHiddenData() {
        byte[] pdf = SyntheticPdf.minimal();
        byte[] appended = java.util.Arrays.copyOf(pdf, pdf.length + 2048);

        assertThat(check(appended)).containsExactly("InvalidPdf");
    }

    @ParameterizedTest
    @ValueSource(strings = {"/S /JavaScript /JS (app.alert(1))", "/JS(x)", "/S/Launch", "/EmbeddedFiles 5 0 R",
        "/Type /EmbeddedFile", "/RichMedia<<>>", "/XFA [1 0 R]", "/AA <<>>", "/S /SubmitForm", "/S /ImportData",
        "/S /GoToR", "/S /GoToE", "/S /Rendition", "/Encrypt 8 0 R", "/Type /ObjStm", "/J#53 (x)", "/#4aavaScript",
        "/L#61unch"})
    void rejectsActiveEmbeddedOrUninspectableContent(String dictionary) {
        assertThat(check(SyntheticPdf.withObject("9 0 obj << " + dictionary + " >> endobj"))).containsExactly("ForbiddenContent");
    }

    @Test
    void similarHarmlessNamesAreAccepted() {
        assertThat(check(SyntheticPdf.withObject("9 0 obj << /AAfont 1 /JSON 2 /Launcher 3 /Title (JavaScript) >> endobj"))).isEmpty();
    }

    @ParameterizedTest
    @CsvSource(nullValues = "null", value = {
        "rapor.pdf, rapor.pdf",
        "İstirahat Raporu (1).pdf, İstirahat Raporu (1).pdf",
        "../../etc/passwd.pdf, passwd.pdf",
        "C:\\Users\\x\\rapor.pdf, rapor.pdf",
        "a<b>\"c.pdf, a_b__c.pdf",
        ".pdf, report.pdf",
        "null, report.pdf",
        "'', report.pdf",
        "klasor/, report.pdf"})
    void fileNamesAreReducedToASafeDisplayName(String original, String expected) {
        assertThat(PdfPolicy.safeName(original)).isEqualTo(expected);
    }

    @Test
    void controlCharactersAndLongNamesAreNeutralized() {
        assertThat(PdfPolicy.safeName("rapor\r\nX-Header: 1.pdf")).isEqualTo("rapor__X-Header_ 1.pdf");
        assertThat(PdfPolicy.safeName("x".repeat(400) + ".pdf")).hasSize(150).endsWith(".pdf");
    }
}
