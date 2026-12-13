package org.hmscommunity.security.accounts;

import java.sql.Array;
import java.sql.SQLException;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import org.hmscommunity.common.persistence.DatabaseAccess;
import org.hmscommunity.common.web.ApiException;
import org.hmscommunity.security.AuthenticatedStaff;
import org.hmscommunity.security.StaffRole;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/**
 * US-05 (#170): rol–yetki matrisi. Erişim {@code ROLE_PERMISSION_MANAGE} iznine bağlıdır.
 *
 * <p>Matrisin tek doğruluk kaynağı {@code role_permissions} tablosudur; backend her istekte oturumun izinlerini
 * buradan okuduğu için değişiklik yeniden dağıtım gerektirmeden etkili olur. Yönetici her izne sahiptir ve
 * yönetici rolünün izinleri kaldırılamaz ({@code HS005}); verme/kaldırma tetikleyiciyle loglanır.
 */
@RestController
class RolePermissionController {

    private final DatabaseAccess database;

    RolePermissionController(DatabaseAccess database) {
        this.database = database;
    }

    @GetMapping("/api/v1/role-permissions")
    RolePermissionMatrix matrix() {
        List<PermissionInfo> permissions = database.jdbc()
            .sql("SELECT code, module, story, description_en FROM permissions ORDER BY id")
            .query((row, rowNumber) -> new PermissionInfo(row.getString("code"), row.getString("module"),
                row.getString("story"), row.getString("description_en")))
            .list();
        List<RoleGrants> roles = database.jdbc().sql("""
                SELECT r.code,
                       ARRAY(SELECT p.code FROM role_permissions rp JOIN permissions p ON p.id = rp.permission_id
                             WHERE rp.role_id = r.id ORDER BY p.id) AS permissions
                FROM roles r
                ORDER BY r.id
                """)
            .query((row, rowNumber) -> new RoleGrants(StaffRole.fromApiName(row.getString("code")),
                codes(row.getArray("permissions"))))
            .list();
        return new RolePermissionMatrix(permissions, roles);
    }

    @PutMapping("/api/v1/role-permissions/{role}/{permission}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Transactional
    public void grant(@PathVariable String role, @PathVariable String permission,
            @AuthenticationPrincipal AuthenticatedStaff actor) {
        requireKnown(role, permission);
        database.bind(actor.accountId(), actor.sessionId());
        database.jdbc().sql("""
                INSERT INTO role_permissions (role_id, permission_id)
                SELECT r.id, p.id FROM roles r, permissions p WHERE r.code = ? AND p.code = ?
                ON CONFLICT DO NOTHING
                """)
            .params(role, permission).update();
    }

    @DeleteMapping("/api/v1/role-permissions/{role}/{permission}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Transactional
    public void revoke(@PathVariable String role, @PathVariable String permission,
            @AuthenticationPrincipal AuthenticatedStaff actor) {
        requireKnown(role, permission);
        database.bind(actor.accountId(), actor.sessionId());
        database.jdbc().sql("""
                DELETE FROM role_permissions
                WHERE role_id = (SELECT id FROM roles WHERE code = ?)
                  AND permission_id = (SELECT id FROM permissions WHERE code = ?)
                """)
            .params(role, permission).update();
    }

    private void requireKnown(String role, String permission) {
        boolean known = database.jdbc().sql("""
                SELECT EXISTS (SELECT 1 FROM roles WHERE code = ?) AND EXISTS (SELECT 1 FROM permissions WHERE code = ?)
                """)
            .params(role, permission).query(Boolean.class).single();
        if (!known) {
            throw new ApiException(HttpStatus.NOT_FOUND, "ROLE_PERMISSION_NOT_FOUND", "Role or permission not found",
                "No role or permission exists with this code.");
        }
    }

    private static List<String> codes(Array array) throws SQLException {
        if (array == null) {
            return List.of();
        }
        return new ArrayList<>(Arrays.asList((String[]) array.getArray()));
    }

    /** OpenAPI {@code PermissionInfo}. */
    record PermissionInfo(String code, String module, String story, String description) {
    }

    /** OpenAPI {@code RoleGrants}: rolün {@code role_permissions} tablosundaki izinleri. */
    record RoleGrants(StaffRole role, List<String> permissions) {
    }

    /** OpenAPI {@code RolePermissionMatrix}. */
    record RolePermissionMatrix(List<PermissionInfo> permissions, List<RoleGrants> roles) {
    }
}
