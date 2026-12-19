package org.hmscommunity.inpatient.api;

import java.util.List;
import org.hmscommunity.inpatient.application.WardOccupancyService;
import org.hmscommunity.security.authentication.StaffAuthenticationToken;
import org.hmscommunity.security.authorization.Permission;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * US-22 (#168): yatak doluluğu, salt okunur. Kullanımdaki servisler listelenir; kapalı servisler yalnızca servis
 * yönetimi ({@code WARD_MANAGE}) için {@code includeClosed=true} ile eklenir.
 */
@RestController
public class WardOccupancyController {
    private final WardOccupancyService occupancy;

    public WardOccupancyController(WardOccupancyService occupancy) {
        this.occupancy = occupancy;
    }

    @GetMapping("/api/v1/wards")
    public List<WardResponse> list(@RequestParam(defaultValue = "false") boolean includeClosed,
            StaffAuthenticationToken authentication) {
        boolean mayView = authentication.getAuthorities()
            .contains(new SimpleGrantedAuthority(Permission.WARD_OCCUPANCY_VIEW.authority()));
        boolean mayManage = authentication.getAuthorities()
            .contains(new SimpleGrantedAuthority(Permission.WARD_MANAGE.authority()));
        if ((includeClosed && !mayManage) || (!includeClosed && !mayView)) {
            throw new AccessDeniedException("Closed wards are listed for ward management only");
        }
        return occupancy.list(includeClosed).stream().map(WardResponse::from).toList();
    }
}
