package org.hmscommunity.outpatient;

import java.util.Optional;
import java.util.UUID;

/**
 * Muayenelere salt okunur erişim. US-17.1 (#119) muayene notunu bu arayüz üzerinden bağlar; muayeneyi başlatan
 * ve tamamlayan akış US-15'e (#108) aittir ve buraya dahil değildir (bkz. V8 migration'ındaki sözleşme).
 */
public interface EncounterDirectory {

    Optional<EncounterReference> find(UUID encounterId);
}
