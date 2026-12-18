package org.hmscommunity.departments;

import java.util.List;
import java.util.UUID;
import org.hmscommunity.common.persistence.DatabaseAccess;
import org.hmscommunity.common.web.FieldViolation;
import org.hmscommunity.common.web.RequestValidationException;
import org.hmscommunity.security.AuthenticatedStaff;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/**
 * US-05 (#167, #170): yöneticinin departman eklemesi ({@code POST /api/v1/departments}). Erişim
 * {@code DEPARTMENT_MANAGE} iznine bağlıdır. Ad 1–100 karakterdir ve büyük/küçük harf duyarsız benzersizdir
 * (V1 {@code uq_departments_name}); ekleme veritabanı tetikleyicisiyle loglanır.
 *
 * <p>Karşılaştırma Türkçe ICU harmanlamasıyla yapılır: veritabanının varsayılan {@code lower()} işlevi yerel
 * ayara bağlıdır ve {@code İ/I} harflerini eşlemeyebilir; böylece "SENTETİK BÖLÜM" ile "Sentetik Bölüm" aynı sayılır.
 */
@RestController
class DepartmentAdministrationController {

    static final int MAX_NAME_LENGTH = 100;

    private final DatabaseAccess database;

    DepartmentAdministrationController(DatabaseAccess database) {
        this.database = database;
    }

    @PostMapping("/api/v1/departments")
    @ResponseStatus(HttpStatus.CREATED)
    @Transactional
    public DepartmentsRepository.Department create(@RequestBody NewDepartment input,
            @AuthenticationPrincipal AuthenticatedStaff actor) {
        String name = input.name() == null ? "" : input.name().strip().replaceAll("\\s+", " ");
        if (name.isEmpty() || name.length() > MAX_NAME_LENGTH) {
            throw new RequestValidationException(List.of(new FieldViolation("name", name.isEmpty() ? "NotBlank" : "Size",
                name.isEmpty() ? "must not be blank" : "size must be between 1 and " + MAX_NAME_LENGTH)));
        }
        boolean exists = database.jdbc().sql("""
                SELECT EXISTS (SELECT 1 FROM departments
                               WHERE lower(name COLLATE "tr-TR-x-icu") = lower(CAST(? AS text) COLLATE "tr-TR-x-icu"))
                """)
            .param(name).query(Boolean.class).single();
        if (exists) {
            throw new RequestValidationException(List.of(new FieldViolation("name", "Unique", "is already in use")));
        }
        database.bind(actor.accountId(), actor.sessionId());
        UUID id = database.jdbc().sql("INSERT INTO departments (name) VALUES (?) RETURNING id")
            .param(name).query(UUID.class).single();
        return new DepartmentsRepository.Department(id, name);
    }

    /** OpenAPI {@code NewDepartment}. */
    record NewDepartment(String name) {
    }
}
