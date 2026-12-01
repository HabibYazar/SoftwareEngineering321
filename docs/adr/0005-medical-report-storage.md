# ADR-0005 — Medical report (PDF) storage

**Status:** Proposed (US-17.3, #133)

## Decision

PDF attachments of medical reports are stored in PostgreSQL: metadata in `medical_reports`, bytes in
`medical_report_files.content` (`bytea`, migration V9). No file is written to the application file system.

## Why

- **Same protection as the rest of the record.** Permission guards, the audit trail, transactions, backups and the
  reasoned complete deletion of a patient (`patient_delete`, ON DELETE CASCADE) cover the file automatically. A file
  system or object store would need its own access control, backup and orphan clean-up.
- **No path handling.** The file name is display metadata only and is never used as a path, so path traversal is
  impossible. Files are never served from a static directory; every download passes authorization and is audited.
- **On-premise, single deployment** (ADR-0001, ADR-0002): no additional service to operate.

## Safeguards

| Rule | Application (`PdfPolicy`) | Database (V9) |
|---|---|---|
| At most 5 MiB | 413 `FILE_TOO_LARGE` (also multipart limits) | CHECK |
| PDF only: media type, `.pdf` name, `%PDF-1.x/2.0` header, `%%EOF` trailer | 400 | header CHECK |
| No active or uninspectable content (JavaScript, Launch, embedded files, XFA, encryption, object streams, ...) | 400 | — |
| File name reduced to a safe display name | yes | CHECK (no path separators or control characters) |
| Content matches the stored size and SHA-256 | computed | trigger |
| Only the author physician adds a report; reports are immutable | yes | guard, no UPDATE/DELETE grant |

Uploads are kept in memory while processed (multipart threshold above the request limit), so no patient file is left
in a temporary directory. Downloads are sent as `attachment` with `nosniff`, `no-store` and a sandboxing CSP.

## Limits and consequences

- The content check is a conservative byte scan, not a malware scanner. PDFs that use compressed object streams
  cannot be inspected and are rejected (export as PDF 1.4 / without object streams). Rarely, random binary data may
  look like a blocked name and a harmless file is rejected; the check never errs in the other direction for plain
  objects.
- Database size grows with attachments. Listing never reads the bytes. If volume becomes a problem, only
  `MedicalReportRepository` has to change to move the bytes to another store.
- The reverse proxy must allow request bodies up to 6 MiB on `/api/`.
- Only synthetic documents may be uploaded in this project.
