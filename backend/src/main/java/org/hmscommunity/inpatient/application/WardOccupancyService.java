package org.hmscommunity.inpatient.application;

import java.util.List;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** US-22 (#168): salt okunur doluluk ekranı; durum sayıları yanıt katmanında listelenen yataklardan hesaplanır. */
@Service
@Transactional(readOnly = true)
public class WardOccupancyService {
    private final WardOccupancyRepository repository;

    public WardOccupancyService(WardOccupancyRepository repository) {
        this.repository = repository;
    }

    public List<WardOccupancyRepository.Ward> list(boolean includeClosed) {
        return repository.list(includeClosed);
    }
}
