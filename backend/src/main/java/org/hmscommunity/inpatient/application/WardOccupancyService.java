package org.hmscommunity.inpatient.application;

import java.util.List;
import org.springframework.stereotype.Service;

/** Optional read-only occupancy screen; not an inpatient admission/discharge workflow. */
@Service
public class WardOccupancyService {
    private final WardOccupancyRepository repository;

    public WardOccupancyService(WardOccupancyRepository repository) {
        this.repository = repository;
    }

    public List<WardOccupancyRepository.Ward> list() {
        return repository.list();
    }
}
