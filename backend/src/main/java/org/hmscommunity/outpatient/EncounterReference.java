package org.hmscommunity.outpatient;

import java.util.UUID;

/**
 * Diğer modüllerin bir muayeneye başvurmak için ihtiyaç duyduğu bilgiler.
 *
 * @param physicianId muayeneyi yürüten doktorun personel kimliği
 * @param active muayene sürüyor mu (hem muayene hem randevu IN_EXAMINATION); tamamlanan muayene salt okunurdur
 */
public record EncounterReference(UUID id, UUID appointmentId, UUID patientId, UUID physicianId, boolean active) {
}
