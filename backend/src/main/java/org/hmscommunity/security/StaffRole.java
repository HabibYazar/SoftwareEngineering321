package org.hmscommunity.security;

import com.fasterxml.jackson.annotation.JsonValue;

/**
 * Personel rolleri: User_Story_V3'teki yedi rol ve PO kararıyla (#323, V21) eklenen Doktor.
 * JSON gösterimi sözleşmedeki {@code LoginResponse.role} enum değerleriyle birebir aynıdır.
 */
public enum StaffRole {
    ADMINISTRATOR("Administrator"),
    RECEPTIONIST("Receptionist"),
    PHYSICIAN("Physician"),
    NURSE("Nurse"),
    PATIENT_CARE_ASSISTANT("PatientCareAssistant"),
    LAB_TECHNICIAN("LabTechnician"),
    CLEANING_STAFF("CleaningStaff"),
    /** #323: Hekim ile aynı başlangıç izinlerine sahip, ayrı yönetilen hekim kategorisi rolü ("Doktor"). */
    DOCTOR("Doctor");

    private final String apiName;

    StaffRole(String apiName) {
        this.apiName = apiName;
    }

    @JsonValue
    public String apiName() {
        return apiName;
    }

    /**
     * Rol hekim kategorisinde mi (veritabanında {@code roles.is_physician})? Departman ataması, doktor dizini,
     * randevu ve vardiya bu kategoriye bakar; tek tek rol kodu karşılaştırılmaz.
     */
    public boolean isPhysician() {
        return this == PHYSICIAN || this == DOCTOR;
    }

    /** Spring Security yetki (authority) adı, örn. {@code ROLE_RECEPTIONIST}. */
    public String authority() {
        return "ROLE_" + name();
    }

    /**
     * Veritabanındaki {@code roles.code} değerini (sözleşmedeki adla aynı) role çevirir.
     * Bilinmeyen bir kod sessizce yok sayılmaz; oturum açılmaması için hata verilir (fail-closed).
     */
    public static StaffRole fromApiName(String apiName) {
        for (StaffRole role : values()) {
            if (role.apiName.equals(apiName)) {
                return role;
            }
        }
        throw new IllegalArgumentException("Unknown staff role code: " + apiName);
    }
}
