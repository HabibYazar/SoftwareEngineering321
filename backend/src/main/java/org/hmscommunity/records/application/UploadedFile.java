package org.hmscommunity.records.application;

/** İstemcinin gönderdiği dosya; adı ve türü güvenilmez girdidir (bkz. {@link PdfPolicy}). */
public record UploadedFile(String fileName, String contentType, byte[] content) {
}
