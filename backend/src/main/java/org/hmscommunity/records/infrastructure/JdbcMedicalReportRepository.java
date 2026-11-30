package org.hmscommunity.records.infrastructure;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.hmscommunity.common.persistence.DatabaseAccess;
import org.hmscommunity.records.application.MedicalReportRepository;
import org.hmscommunity.records.domain.MedicalReport;
import org.hmscommunity.records.domain.MedicalReport.Attachment;
import org.hmscommunity.records.domain.ReportType;
import org.hmscommunity.security.AuthenticatedStaff;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;

/** US-17.3: raporları ve PDF eklerini PostgreSQL'de saklar (V9; docs/adr/0005-medical-report-storage.md). */
@Repository
class JdbcMedicalReportRepository implements MedicalReportRepository {

    private static final String SELECT_REPORT = "SELECT r.id, r.patient_id, r.type, r.title, r.report_date, %s AS content, "
        + "r.author_id, s.display_name AS author_name, r.file_name, r.file_size, r.file_sha256, r.created_at "
        + "FROM medical_reports r JOIN staff_members s ON s.id = r.author_id WHERE r.patient_id = ? ";

    private final DatabaseAccess database;

    JdbcMedicalReportRepository(DatabaseAccess database) {
        this.database = database;
    }

    @Override
    public List<MedicalReport> findByPatient(UUID patientId) {
        return database.jdbc().sql(SELECT_REPORT.formatted("NULL") + "ORDER BY r.report_date, r.created_at, r.id")
            .param(patientId).query(JdbcMedicalReportRepository::map).list();
    }

    @Override
    public Optional<MedicalReport> find(UUID patientId, UUID reportId) {
        return database.jdbc().sql(SELECT_REPORT.formatted("r.content") + "AND r.id = ?")
            .params(patientId, reportId).query(JdbcMedicalReportRepository::map).optional();
    }

    @Override
    public Optional<byte[]> findFile(UUID reportId) {
        return database.jdbc().sql("SELECT content FROM medical_report_files WHERE report_id = ?")
            .param(reportId).query((row, rowNumber) -> row.getBytes("content")).optional();
    }

    @Override
    @Transactional
    public MedicalReport insert(MedicalReport report, byte[] file, AuthenticatedStaff actor) {
        database.bind(actor.accountId(), actor.sessionId());
        Attachment attachment = report.attachment();
        database.jdbc().sql("""
                INSERT INTO medical_reports (id, patient_id, author_id, type, title, report_date, content,
                                             file_name, file_size, file_sha256)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """)
            .params(report.id(), report.patientId(), report.authorId(), report.type().name(), report.title(),
                report.reportDate(), report.content(), attachment == null ? null : attachment.fileName(),
                attachment == null ? null : attachment.size(), attachment == null ? null : attachment.sha256())
            .update();
        if (attachment != null) {
            database.jdbc().sql("INSERT INTO medical_report_files (report_id, content) VALUES (?, ?)")
                .param(report.id()).param(file).update();
        }
        return find(report.patientId(), report.id()).orElseThrow();
    }

    private static MedicalReport map(ResultSet row, int rowNumber) throws SQLException {
        String fileName = row.getString("file_name");
        return new MedicalReport(row.getObject("id", UUID.class), row.getObject("patient_id", UUID.class),
            ReportType.valueOf(row.getString("type")), row.getString("title"), row.getObject("report_date", LocalDate.class),
            row.getString("content"), row.getObject("author_id", UUID.class), row.getString("author_name"),
            fileName == null ? null : new Attachment(fileName, row.getInt("file_size"), row.getString("file_sha256")),
            row.getObject("created_at", OffsetDateTime.class).toInstant());
    }
}
