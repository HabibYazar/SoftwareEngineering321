package org.hmscommunity.records.domain;

/** US-17.2 tıbbi geçmiş başlıkları; API alanlarıyla birebir eşleşir. */
public enum HistoryCategory {
    CHRONIC_CONDITION("chronicConditions"),
    PAST_ILLNESS("previousIllnesses"),
    SURGERY("surgeries");

    private final String apiField;

    HistoryCategory(String apiField) {
        this.apiField = apiField;
    }

    public String apiField() {
        return apiField;
    }
}
