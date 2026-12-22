package org.hmscommunity.inpatient.api;

import com.fasterxml.jackson.annotation.JsonInclude;
import java.time.Instant;
import java.util.EnumMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.hmscommunity.inpatient.application.WardOccupancyRepository.Bed;
import org.hmscommunity.inpatient.application.WardOccupancyRepository.Ward;
import org.hmscommunity.inpatient.domain.BedStatus;

/**
 * OpenAPI {@code WardOccupancy}: servis, yatakları ve her durumdaki yatak sayısı. {@code statusCounts} her zaman dört
 * durumun tamamını içerir ve listelenen yataklardan hesaplanır; {@code occupied} V15 istemcileri için korunur.
 */
@JsonInclude(JsonInclude.Include.NON_NULL)
public record WardResponse(UUID id, String name, boolean active, UUID departmentId, String department, List<BedResponse> beds,
        Map<BedStatus, Long> statusCounts, int total) {

    @JsonInclude(JsonInclude.Include.NON_NULL)
    public record BedResponse(UUID id, String label, boolean occupied, BedStatus status, String statusReason,
            Instant statusChangedAt, long version, String room) {

        static BedResponse from(Bed bed) {
            return new BedResponse(bed.id(), bed.label(), bed.occupied(), bed.status(), bed.statusReason(),
                bed.statusChangedAt(), bed.version(), bed.room());
        }
    }

    static WardResponse from(Ward ward) {
        Map<BedStatus, Long> counts = new EnumMap<>(BedStatus.class);
        for (BedStatus status : BedStatus.values()) {
            counts.put(status, 0L);
        }
        ward.beds().forEach(bed -> counts.merge(bed.status(), 1L, Long::sum));
        return new WardResponse(ward.id(), ward.name(), ward.active(), ward.departmentId(), ward.department(),
            ward.beds().stream().map(BedResponse::from).toList(),
            counts, ward.beds().size());
    }
}
