package org.hmscommunity.security.authentication;

import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/**
 * US-01 (#118) kimlik doğrulama uç noktaları; sözleşme {@code api/openapi.yaml} içindeki
 * {@code loginStaff}, {@code logoutStaff} ve {@code getCurrentSession} işlemleridir.
 */
@RestController
@RequestMapping("/api/v1/auth")
public class AuthController {

    private final AuthenticationService authenticationService;
    private final OwnPasswordService ownPassword;

    public AuthController(AuthenticationService authenticationService, OwnPasswordService ownPassword) {
        this.authenticationService = authenticationService;
        this.ownPassword = ownPassword;
    }

    /** US-01 (#341): own password change; other sessions of the account end, this one stays valid. */
    @PutMapping("/password")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void changePassword(@RequestBody ChangePasswordRequest request, StaffAuthenticationToken authentication) {
        ownPassword.change(authentication.getPrincipal(), request.currentPassword(), request.newPassword());
    }

    @PostMapping("/login")
    public LoginResponse login(@Valid @RequestBody LoginRequest request) {
        return LoginResponse.from(authenticationService.login(request.username(), request.password()));
    }

    @PostMapping("/logout")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void logout(StaffAuthenticationToken authentication) {
        authenticationService.logout(authentication);
    }

    /** US-02/US-05: arayüz menüsünü ve sayfalarını rolün o anki izinlerinden kurar; işlem yalnızca okur. */
    @GetMapping("/session")
    public CurrentSession session(StaffAuthenticationToken authentication) {
        return authenticationService.currentSession(authentication);
    }
}
