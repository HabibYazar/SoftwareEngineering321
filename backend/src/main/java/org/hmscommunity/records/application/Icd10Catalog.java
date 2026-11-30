package org.hmscommunity.records.application;

import java.util.List;
import java.util.Optional;
import org.hmscommunity.records.domain.Icd10Code;

/** Tanı için seçilebilecek, önceden tanımlı ICD-10 alt kümesi (V8; içerik #117'ye aittir). */
public interface Icd10Catalog {

    /** Etkin kodlar, koda göre sıralı. */
    List<Icd10Code> active();

    Optional<Icd10Code> findActive(String code);
}
