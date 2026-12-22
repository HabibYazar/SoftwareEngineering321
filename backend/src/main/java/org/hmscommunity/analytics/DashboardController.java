package org.hmscommunity.analytics;

import java.time.LocalDate;
import java.util.Arrays;
import java.util.EnumSet;
import java.util.Set;
import org.hmscommunity.security.authentication.StaffAuthenticationToken;
import org.hmscommunity.security.authorization.Permission;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** Ana sayfa: giriş yapmış her personel çağırabilir, dönen bölümleri personelin izinleri belirler. */
@RestController
class DashboardController {

    private final DashboardService dashboard;

    DashboardController(DashboardService dashboard) {
        this.dashboard = dashboard;
    }

    @GetMapping("/api/v1/dashboard")
    Dashboard dashboard(@RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to,
            StaffAuthenticationToken authentication) {
        Set<Permission> permissions = EnumSet.noneOf(Permission.class);
        Arrays.stream(Permission.values())
            .filter(permission -> authentication.getAuthorities().contains(new SimpleGrantedAuthority(permission.authority())))
            .forEach(permissions::add);
        return dashboard.dashboard(from, to, permissions, authentication.getPrincipal());
    }
}
