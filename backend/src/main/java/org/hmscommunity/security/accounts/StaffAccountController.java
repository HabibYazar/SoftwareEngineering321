package org.hmscommunity.security.accounts;

import java.util.List;
import java.util.UUID;
import org.hmscommunity.security.AuthenticatedStaff;
import org.hmscommunity.security.accounts.StaffAccountRepository.NewStaffAccount;
import org.hmscommunity.security.accounts.StaffAccountRepository.StaffAccountChanges;
import org.hmscommunity.security.accounts.StaffAccountRepository.StaffAccountView;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/**
 * US-05 (#170): personel hesabı yönetimi. Erişim güvenlik zincirinde {@code STAFF_ACCOUNT_MANAGE} iznine
 * (departman ataması {@code DEPARTMENT_MANAGE} iznine) bağlıdır; veritabanı aynı izinleri ayrıca denetler.
 */
@RestController
@RequestMapping("/api/v1/staff-accounts")
class StaffAccountController {

    private final StaffAccountService accounts;

    StaffAccountController(StaffAccountService accounts) {
        this.accounts = accounts;
    }

    @GetMapping
    List<StaffAccountView> list() {
        return accounts.list();
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    StaffAccountView create(@RequestBody NewStaffAccount input, @AuthenticationPrincipal AuthenticatedStaff actor) {
        return accounts.create(input, actor);
    }

    @PutMapping("/{accountId}")
    StaffAccountView update(@PathVariable UUID accountId, @RequestBody StaffAccountChanges input,
            @AuthenticationPrincipal AuthenticatedStaff actor) {
        return accounts.update(accountId, input, actor);
    }

    @PostMapping("/{accountId}/deactivate")
    StaffAccountView deactivate(@PathVariable UUID accountId, @AuthenticationPrincipal AuthenticatedStaff actor) {
        return accounts.setActive(accountId, false, actor);
    }

    @PostMapping("/{accountId}/activate")
    StaffAccountView activate(@PathVariable UUID accountId, @AuthenticationPrincipal AuthenticatedStaff actor) {
        return accounts.setActive(accountId, true, actor);
    }

    @PutMapping("/{accountId}/password")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void resetPassword(@PathVariable UUID accountId, @RequestBody PasswordReset input,
            @AuthenticationPrincipal AuthenticatedStaff actor) {
        accounts.resetPassword(accountId, input.password(), actor);
    }

    @PutMapping("/{accountId}/department")
    StaffAccountView assignDepartment(@PathVariable UUID accountId, @RequestBody DepartmentAssignment input,
            @AuthenticationPrincipal AuthenticatedStaff actor) {
        return accounts.assignDepartment(accountId, input.departmentId(), actor);
    }

    /** OpenAPI {@code PasswordReset}. {@code toString} parolayı içermez. */
    record PasswordReset(String password) {
        @Override
        public String toString() {
            return "PasswordReset[password=<redacted>]";
        }
    }

    /** OpenAPI {@code DepartmentAssignment}; {@code null} atamayı kaldırır. */
    record DepartmentAssignment(UUID departmentId) {
    }
}
