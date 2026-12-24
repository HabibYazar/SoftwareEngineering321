package org.hmscommunity.security.authorization;

/**
 * HTTP katmanında korunan iş fonksiyonları (US-02, #132).
 *
 * <p>Adlar veritabanındaki izin kataloğunun ({@code permissions.code}, V1/V3 migration'ları) kodlarıyla
 * birebir aynıdır. Rol–izin matrisinin tek doğruluk kaynağı veritabanıdır ({@code role_permissions} ve
 * yöneticiyi her izne sahip sayan {@code has_permission()}); backend her istekte oturumun izinlerini
 * veritabanından okur ve kendi ayrı bir matris tutmaz. Böylece Administrator'ın US-05 kapsamında matrisi
 * değiştirmesi yeniden dağıtım gerektirmez ve HTTP ile veritabanı kuralları birbirinden ayrışamaz.
 *
 * <p>Veritabanında ayrı bir "arama" izni yoktur; US-07 araması kayıt görüntülemenin bir yolu olduğundan
 * {@link #PATIENT_VIEW} ile korunur.
 */
public enum Permission {
    /** US-05: personel hesabı oluşturma, düzenleme, devre dışı bırakma, rol değiştirme ve parola sıfırlama. */
    STAFF_ACCOUNT_MANAGE,
    /** US-05: rol–yetki matrisini düzenleme. */
    ROLE_PERMISSION_MANAGE,
    /** US-05: departman ekleme, hekim–departman ataması ve hekim çalışma saatleri (V6 tetikleyicisi). */
    DEPARTMENT_MANAGE,
    /** US-04: denetim kayıtlarını arama ({@code audit_search}). */
    AUDIT_LOG_VIEW,
    /** US-06: hasta kaydı oluşturma. */
    PATIENT_CREATE,
    /** US-07/US-08: hasta arama ve tek bir hasta kaydını görüntüleme. */
    PATIENT_VIEW,
    /** US-08: hasta bilgilerini güncelleme. */
    PATIENT_UPDATE,
    /** US-09: departmanları ve departmana göre doktorları listeleme (V4 migration'ı). */
    DOCTOR_DIRECTORY_VIEW,
    /** US-11: boş slotları görme ve randevu oluşturma (V6 migration'ı). */
    APPOINTMENT_CREATE,
    /** US-12/US-13: iptal veya taşıma için herhangi bir doktorun günlük randevularını görme. */
    APPOINTMENT_VIEW,
    /** US-12: randevu iptali. */
    APPOINTMENT_CANCEL,
    /** US-13: randevuyu başka slota taşıma. */
    APPOINTMENT_RESCHEDULE,
    /** US-16 (#112, #361): hastanın geldiğini (WAITING) veya gelmediğini (NO_SHOW) kaydetme (V27, V29): Resepsiyonist. */
    APPOINTMENT_CHECK_IN,
    /** US-14: hekimin yalnızca kendi günlük randevularını görmesi. */
    APPOINTMENT_VIEW_OWN,
    /** US-15: hekimin kendi randevusunda muayeneyi başlatması ve tamamlaması (V6 migration'ı). */
    ENCOUNTER_MANAGE,
    /** US-17.x/US-18: hastanın tıbbi kaydını görme (V7 migration'ı). */
    CLINICAL_RECORD_VIEW,
    /** US-17.2/US-17.3: tıbbi geçmiş, alerji, ilaç ve rapor kaydetme. */
    CLINICAL_RECORD_EDIT,
    /** US-17.1: hekimin kendi muayenesine not ve tanı yazması (V8 migration'ı). */
    CLINICAL_NOTE_EDIT,
    /** US-22: servis ve yatak doluluğunu görme (V15, V17). */
    WARD_OCCUPANCY_VIEW,
    /** US-23 (#299): açık yatışları görme (V18): Hekim, Doktor, Hemşire, Resepsiyonist. */
    ADMISSION_VIEW,
    /** US-23 (#299): hastayı müsait yatağa yatırma ve taburcu etme (V18, V19): Hekim, Doktor, Hemşire. */
    ADMISSION_MANAGE,
    /** US-24 (#315): servis ve yatak ekleme, düzenleme, servisi kapatma/açma, boş yatağı silme (V19): Yönetici. */
    WARD_MANAGE,
    /** US-24 (#315): hastası olmayan yatağın durumunu değiştirme (V19): Hemşire. */
    BED_STATUS_MANAGE,
    /** US-24 (#315): temizlenen yatağı müsait yapma ve temizlik listesini görme (V19): Temizlik Personeli. */
    BED_CLEANING_COMPLETE,
    /** US-19: muayene sırasında laboratuvar testi isteme (V16). */
    LAB_REQUEST_CREATE,
    /** US-20: bekleyen laboratuvar isteklerini görme (V16): Laborant. */
    LAB_WORKLIST_VIEW,
    /** US-20: laboratuvar sonucu girme (V16): Laborant. */
    LAB_RESULT_ENTER,
    /** US-19/US-21: muayenenin laboratuvar istek ve sonuçlarını görme (V16): Hekim, Doktor. */
    LAB_RESULT_VIEW;

    /** Spring Security yetki adı; veritabanındaki izin koduyla aynıdır. */
    public String authority() {
        return name();
    }
}
