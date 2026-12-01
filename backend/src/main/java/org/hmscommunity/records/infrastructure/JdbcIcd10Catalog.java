package org.hmscommunity.records.infrastructure;

import java.util.List;
import java.util.Optional;
import org.hmscommunity.common.persistence.DatabaseAccess;
import org.hmscommunity.records.application.Icd10Catalog;
import org.hmscommunity.records.domain.Icd10Code;
import org.springframework.stereotype.Repository;

/** {@link Icd10Catalog} için PostgreSQL uygulaması (V8 icd10_codes). */
@Repository
class JdbcIcd10Catalog implements Icd10Catalog {

    private final DatabaseAccess database;

    JdbcIcd10Catalog(DatabaseAccess database) {
        this.database = database;
    }

    @Override
    public List<Icd10Code> active() {
        return database.jdbc().sql("SELECT code, title FROM icd10_codes WHERE is_active ORDER BY code COLLATE \"C\"")
            .query((row, rowNumber) -> new Icd10Code(row.getString("code"), row.getString("title")))
            .list();
    }

    @Override
    public Optional<Icd10Code> findActive(String code) {
        return database.jdbc().sql("SELECT code, title FROM icd10_codes WHERE is_active AND code = ?")
            .param(code)
            .query((row, rowNumber) -> new Icd10Code(row.getString("code"), row.getString("title")))
            .optional();
    }
}
