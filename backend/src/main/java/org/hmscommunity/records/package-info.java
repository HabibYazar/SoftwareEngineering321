/**
 * Elektronik Tıbbi Kayıtlar (EMR) modülü: US-17.1 muayene notu ve tanı, US-17.2 tıbbi geçmiş ve alerjiler,
 * US-17.3 ilaçlar ve raporlar.
 *
 * <p>Tıbbi içerik yalnızca {@code CLINICAL_RECORD_VIEW} izniyle okunur; her okuma {@code MEDICAL_RECORD}
 * görüntülemesi olarak denetlenir. Denetim kaydına tıbbi içerik yazılmaz (bkz. V7 audit_clinical_change).
 */
package org.hmscommunity.records;
