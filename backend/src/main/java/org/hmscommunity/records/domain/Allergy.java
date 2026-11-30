package org.hmscommunity.records.domain;

/** @param notes isteğe bağlı açıklama (ör. tepki); yoksa {@code null} */
public record Allergy(AllergyType type, String substance, String notes) {
}
