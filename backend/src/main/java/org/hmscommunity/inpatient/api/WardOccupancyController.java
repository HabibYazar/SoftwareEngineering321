package org.hmscommunity.inpatient.api;

import java.util.List;
import org.hmscommunity.inpatient.application.WardOccupancyRepository.Ward;
import org.hmscommunity.inpatient.application.WardOccupancyService;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

/** Optional US-22 ward occupancy overview. Read-only; no admission workflow. */
@RestController
public class WardOccupancyController {
    private final WardOccupancyService occupancy;

    public WardOccupancyController(WardOccupancyService occupancy) {
        this.occupancy = occupancy;
    }

    @GetMapping("/api/v1/wards")
    public List<Ward> list() {
        return occupancy.list();
    }
}
