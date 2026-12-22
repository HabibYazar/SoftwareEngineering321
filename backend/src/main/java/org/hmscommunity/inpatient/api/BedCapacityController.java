package org.hmscommunity.inpatient.api;

import java.time.LocalDate;
import org.hmscommunity.inpatient.application.BedCapacity;
import org.hmscommunity.inpatient.application.BedCapacityService;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** Yatak kapasitesi analizi ({@code WARD_OCCUPANCY_VIEW}); servis doluluğu ekranı da aynı veriyi kullanır. */
@RestController
class BedCapacityController {

    private final BedCapacityService capacity;

    BedCapacityController(BedCapacityService capacity) {
        this.capacity = capacity;
    }

    @GetMapping("/api/v1/bed-capacity")
    BedCapacity capacity(@RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to) {
        return capacity.capacity(from, to);
    }
}
