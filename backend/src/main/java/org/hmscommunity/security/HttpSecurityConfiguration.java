package org.hmscommunity.security;

import jakarta.servlet.DispatcherType;
import java.util.Map;
import org.hmscommunity.security.authentication.AccessTokenService;
import org.hmscommunity.security.authentication.BearerTokenAuthenticationFilter;
import org.hmscommunity.security.authentication.PasswordChangeRequiredFilter;
import org.hmscommunity.security.authorization.Permission;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpMethod;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.web.configurers.AbstractHttpConfigurer;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.DelegatingPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.authentication.UsernamePasswordAuthenticationFilter;

@Configuration
public class HttpSecurityConfiguration {

    @Bean
    SecurityFilterChain securityFilterChain(HttpSecurity http, AccessTokenService accessTokenService,
            SecurityProblemHandler problemHandler) throws Exception {
        return http
            // Kimlik doğrulama yalnızca Authorization başlığındaki bearer token ile yapılır; çerez tabanlı
            // oturum olmadığından CSRF saldırı yüzeyi yoktur ve sunucu HTTP oturumu oluşturmaz.
            .csrf(AbstractHttpConfigurer::disable)
            .sessionManagement(session -> session.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
            .httpBasic(AbstractHttpConfigurer::disable)
            .formLogin(AbstractHttpConfigurer::disable)
            // Spring'in varsayılan /logout yönlendirmesi kapatılır; çıkış POST /api/v1/auth/logout ile yapılır.
            .logout(AbstractHttpConfigurer::disable)
            .exceptionHandling(exceptions -> exceptions
                .authenticationEntryPoint(problemHandler)
                .accessDeniedHandler(problemHandler))
            .addFilterBefore(new BearerTokenAuthenticationFilter(accessTokenService),
                UsernamePasswordAuthenticationFilter.class)
            // US-01 (#341): geçici parolayla yalnızca parola değişikliği, oturum bilgisi ve çıkış kullanılabilir.
            .addFilterAfter(new PasswordChangeRequiredFilter(problemHandler), BearerTokenAuthenticationFilter.class)
            .authorizeHttpRequests(authorize -> authorize
                // Hata yönlendirmesinin (ERROR dispatch) gerçek durum kodunu koruması için izin verilir.
                .dispatcherTypeMatchers(DispatcherType.ERROR).permitAll()
                .requestMatchers("/api/v1/health").permitAll()
                .requestMatchers(HttpMethod.POST, "/api/v1/auth/login").permitAll()
                .requestMatchers(HttpMethod.POST, "/api/v1/auth/logout").authenticated()
                // US-05: oturumun kendi izinleri; menü bunlardan kurulur, ayrı bir izin gerekmez.
                .requestMatchers(HttpMethod.GET, "/api/v1/auth/session").authenticated()
                // US-01 (#341): her rol kendi parolasını değiştirebilir.
                .requestMatchers(HttpMethod.PUT, "/api/v1/auth/password").authenticated()
                // US-02: izinler her istekte oturumla birlikte veritabanından okunur (bkz. Permission).
                .requestMatchers(HttpMethod.POST, "/api/v1/patients").hasAuthority(Permission.PATIENT_CREATE.authority())
                .requestMatchers(HttpMethod.GET, "/api/v1/patients").hasAuthority(Permission.PATIENT_VIEW.authority())
                .requestMatchers(HttpMethod.GET, "/api/v1/patients/*").hasAuthority(Permission.PATIENT_VIEW.authority())
                .requestMatchers(HttpMethod.PUT, "/api/v1/patients/*").hasAuthority(Permission.PATIENT_UPDATE.authority())
                // US-09: doktor dizini ve departman listesi anonim değildir (SRS FR-09.10).
                .requestMatchers(HttpMethod.GET, "/api/v1/staff", "/api/v1/departments")
                    .hasAuthority(Permission.DOCTOR_DIRECTORY_VIEW.authority())
                // Hekim etkinliği (doktor dizini ve çalışma saatleri analizleri): yalnızca toplam sayılar.
                .requestMatchers(HttpMethod.GET, "/api/v1/staff/activity")
                    .hasAuthority(Permission.DOCTOR_DIRECTORY_VIEW.authority())
                // Gösterge paneli: bölümleri personelin izinlerine göre DashboardService belirler.
                .requestMatchers(HttpMethod.GET, "/api/v1/dashboard").authenticated()
                // US-11: randevu ve boş slotlar.
                .requestMatchers(HttpMethod.GET, "/api/v1/appointments/available-slots")
                    .hasAnyAuthority(Permission.APPOINTMENT_CREATE.authority(), Permission.APPOINTMENT_RESCHEDULE.authority())
                .requestMatchers(HttpMethod.GET, "/api/v1/appointments/slots")
                    .hasAnyAuthority(Permission.APPOINTMENT_CREATE.authority(), Permission.APPOINTMENT_RESCHEDULE.authority())
                .requestMatchers(HttpMethod.POST, "/api/v1/appointments")
                    .hasAuthority(Permission.APPOINTMENT_CREATE.authority())
                // US-14: kendi programı (hekim) veya US-12/US-13 için seçilen doktorun programı.
                .requestMatchers(HttpMethod.GET, "/api/v1/appointments")
                    .hasAnyAuthority(Permission.APPOINTMENT_VIEW_OWN.authority(), Permission.APPOINTMENT_VIEW.authority())
                .requestMatchers(HttpMethod.GET, "/api/v1/appointments/history-clinicians")
                    .hasAuthority(Permission.APPOINTMENT_VIEW.authority())
                // US-12: iptal.
                .requestMatchers(HttpMethod.POST, "/api/v1/appointments/*/cancel")
                    .hasAuthority(Permission.APPOINTMENT_CANCEL.authority())
                // US-16 (#112, #361): geliş ve gelmedi kaydı.
                .requestMatchers(HttpMethod.POST, "/api/v1/appointments/*/check-in", "/api/v1/appointments/*/no-show")
                    .hasAuthority(Permission.APPOINTMENT_CHECK_IN.authority())
                // US-13: taşıma.
                .requestMatchers(HttpMethod.POST, "/api/v1/appointments/*/reschedule")
                    .hasAuthority(Permission.APPOINTMENT_RESCHEDULE.authority())
                // US-15: muayene başlatma ve tamamlama.
                .requestMatchers(HttpMethod.POST, "/api/v1/encounters")
                    .hasAuthority(Permission.ENCOUNTER_MANAGE.authority())
                .requestMatchers(HttpMethod.PATCH, "/api/v1/encounters/*")
                    .hasAuthority(Permission.ENCOUNTER_MANAGE.authority())
                // US-17.2: tıbbi geçmiş ve alerjiler.
                .requestMatchers(HttpMethod.GET, "/api/v1/patients/*/medical-history")
                    .hasAuthority(Permission.CLINICAL_RECORD_VIEW.authority())
                .requestMatchers(HttpMethod.PUT, "/api/v1/patients/*/medical-history")
                    .hasAuthority(Permission.CLINICAL_RECORD_EDIT.authority())
                // US-17.3 & US-18: ilaçlar, tıbbi raporlar ve geçmiş muayeneler.
                .requestMatchers(HttpMethod.GET, "/api/v1/patients/*/medications", "/api/v1/patients/*/reports",
                        "/api/v1/patients/*/reports/*", "/api/v1/patients/*/reports/*/file",
                        "/api/v1/patients/*/examinations")
                    .hasAuthority(Permission.CLINICAL_RECORD_VIEW.authority())
                .requestMatchers(HttpMethod.POST, "/api/v1/patients/*/medications", "/api/v1/patients/*/reports")
                    .hasAuthority(Permission.CLINICAL_RECORD_EDIT.authority())
                .requestMatchers(HttpMethod.PUT, "/api/v1/patients/*/medications/*")
                    .hasAuthority(Permission.CLINICAL_RECORD_EDIT.authority())
                // US-17.1: muayene notu ve tanı. Yazma ayrıca muayenenin doktoruyla sınırlıdır.
                .requestMatchers(HttpMethod.GET, "/api/v1/encounters/*/clinical-note", "/api/v1/icd10-codes")
                    .hasAuthority(Permission.CLINICAL_RECORD_VIEW.authority())
                .requestMatchers(HttpMethod.PUT, "/api/v1/encounters/*/clinical-note")
                    .hasAuthority(Permission.CLINICAL_NOTE_EDIT.authority())
                // US-19..US-21 (#153): laboratuvar. İstek ayrıca muayenenin doktoruyla sınırlıdır (V16).
                .requestMatchers(HttpMethod.GET, "/api/v1/lab-tests")
                    .hasAnyAuthority(Permission.LAB_REQUEST_CREATE.authority(), Permission.LAB_WORKLIST_VIEW.authority(),
                        Permission.LAB_RESULT_VIEW.authority())
                .requestMatchers(HttpMethod.GET, "/api/v1/lab-orders/pending")
                    .hasAuthority(Permission.LAB_WORKLIST_VIEW.authority())
                .requestMatchers(HttpMethod.GET, "/api/v1/lab-orders", "/api/v1/lab-orders/*/results")
                    .hasAuthority(Permission.LAB_RESULT_VIEW.authority())
                .requestMatchers(HttpMethod.POST, "/api/v1/lab-orders")
                    .hasAuthority(Permission.LAB_REQUEST_CREATE.authority())
                .requestMatchers(HttpMethod.POST, "/api/v1/lab-orders/*/results")
                    .hasAuthority(Permission.LAB_RESULT_ENTER.authority())
                // US-04: denetim kayıtları yalnızca okunur; değiştiren/silen bir yol yoktur (#145).
                .requestMatchers(HttpMethod.GET, "/api/v1/audit-events", "/api/v1/audit-events/*", "/api/v1/audit-actions",
                        "/api/v1/audit-entity-types")
                    .hasAuthority(Permission.AUDIT_LOG_VIEW.authority())
                // US-05: hekim–departman ataması departman yönetimidir; diğer hesap işlemleri hesap yönetimidir.
                .requestMatchers(HttpMethod.PUT, "/api/v1/staff-accounts/*/department")
                    .hasAuthority(Permission.DEPARTMENT_MANAGE.authority())
                .requestMatchers(HttpMethod.GET, "/api/v1/staff-accounts")
                    .hasAuthority(Permission.STAFF_ACCOUNT_MANAGE.authority())
                .requestMatchers(HttpMethod.POST, "/api/v1/staff-accounts", "/api/v1/staff-accounts/*/deactivate",
                        "/api/v1/staff-accounts/*/activate")
                    .hasAuthority(Permission.STAFF_ACCOUNT_MANAGE.authority())
                .requestMatchers(HttpMethod.PUT, "/api/v1/staff-accounts/*", "/api/v1/staff-accounts/*/password")
                    .hasAuthority(Permission.STAFF_ACCOUNT_MANAGE.authority())
                .requestMatchers(HttpMethod.GET, "/api/v1/role-permissions")
                    .hasAuthority(Permission.ROLE_PERMISSION_MANAGE.authority())
                .requestMatchers(HttpMethod.PUT, "/api/v1/role-permissions/*/*")
                    .hasAuthority(Permission.ROLE_PERMISSION_MANAGE.authority())
                .requestMatchers(HttpMethod.DELETE, "/api/v1/role-permissions/*/*")
                    .hasAuthority(Permission.ROLE_PERMISSION_MANAGE.authority())
                .requestMatchers(HttpMethod.POST, "/api/v1/departments")
                    .hasAuthority(Permission.DEPARTMENT_MANAGE.authority())
                // US-05 / US-11: hekimin haftalık çalışma saatleri (V6 tetikleyicisiyle aynı izin).
                .requestMatchers(HttpMethod.GET, "/api/v1/staff/*/working-hours")
                    .hasAuthority(Permission.DEPARTMENT_MANAGE.authority())
                .requestMatchers(HttpMethod.PUT, "/api/v1/staff/*/working-hours")
                    .hasAuthority(Permission.DEPARTMENT_MANAGE.authority())
                // US-25 (#320): hekim vardiya ve nöbetleri (çalışma saatleri gibi departman yönetimi).
                .requestMatchers(HttpMethod.GET, "/api/v1/shifts").hasAuthority(Permission.DEPARTMENT_MANAGE.authority())
                .requestMatchers(HttpMethod.POST, "/api/v1/shifts").hasAuthority(Permission.DEPARTMENT_MANAGE.authority())
                .requestMatchers(HttpMethod.PUT, "/api/v1/shifts/*").hasAuthority(Permission.DEPARTMENT_MANAGE.authority())
                .requestMatchers(HttpMethod.DELETE, "/api/v1/shifts/*").hasAuthority(Permission.DEPARTMENT_MANAGE.authority())
                // US-22 (#168): doluluk; kapalı servisler yalnızca servis yönetimi için (denetleyicide denetlenir).
                .requestMatchers(HttpMethod.GET, "/api/v1/wards")
                    .hasAnyAuthority(Permission.WARD_OCCUPANCY_VIEW.authority(), Permission.WARD_MANAGE.authority())
                // US-24 (#315): servis ve yatak yönetimi, yatak durumu ve temizlik listesi.
                .requestMatchers(HttpMethod.POST, "/api/v1/wards", "/api/v1/wards/*/beds")
                    .hasAuthority(Permission.WARD_MANAGE.authority())
                .requestMatchers(HttpMethod.PUT, "/api/v1/wards/*")
                    .hasAuthority(Permission.WARD_MANAGE.authority())
                .requestMatchers(HttpMethod.PUT, "/api/v1/beds/*/status")
                    .hasAnyAuthority(Permission.BED_STATUS_MANAGE.authority(), Permission.BED_CLEANING_COMPLETE.authority())
                .requestMatchers(HttpMethod.PUT, "/api/v1/beds/*")
                    .hasAuthority(Permission.WARD_MANAGE.authority())
                .requestMatchers(HttpMethod.DELETE, "/api/v1/beds/*")
                    .hasAuthority(Permission.WARD_MANAGE.authority())
                // US-24 (#361): bakım iş listesi ve sorumlu seçimi.
                .requestMatchers(HttpMethod.GET, "/api/v1/beds/maintenance", "/api/v1/beds/maintenance/staff")
                    .hasAuthority(Permission.BED_STATUS_MANAGE.authority())
                .requestMatchers(HttpMethod.GET, "/api/v1/beds/cleaning")
                    .hasAuthority(Permission.BED_CLEANING_COMPLETE.authority())
                .requestMatchers(HttpMethod.GET, "/api/v1/beds/*")
                    .hasAnyAuthority(Permission.WARD_OCCUPANCY_VIEW.authority(), Permission.WARD_MANAGE.authority())
                // Yatak kapasitesi ve hastane haritası; düzenleme servis yönetimi iznidir.
                .requestMatchers(HttpMethod.GET, "/api/v1/bed-capacity")
                    .hasAuthority(Permission.WARD_OCCUPANCY_VIEW.authority())
                .requestMatchers(HttpMethod.PUT, "/api/v1/wards/*/department")
                    .hasAuthority(Permission.WARD_MANAGE.authority())
                .requestMatchers(HttpMethod.GET, "/api/v1/facility/floors", "/api/v1/facility/floors/*/map", "/api/v1/facility/buildings")
                    .hasAnyAuthority(Permission.WARD_OCCUPANCY_VIEW.authority(), Permission.WARD_MANAGE.authority(),
                        Permission.BED_CLEANING_COMPLETE.authority())
                .requestMatchers(HttpMethod.POST, "/api/v1/facility/floors", "/api/v1/facility/floors/*/duplicate",
                    "/api/v1/facility/buildings").hasAuthority(Permission.WARD_MANAGE.authority())
                .requestMatchers(HttpMethod.PUT, "/api/v1/facility/floors/*", "/api/v1/facility/floors/*/map",
                    "/api/v1/facility/buildings/*").hasAuthority(Permission.WARD_MANAGE.authority())
                .requestMatchers(HttpMethod.DELETE, "/api/v1/facility/floors/*", "/api/v1/facility/buildings/*")
                    .hasAuthority(Permission.WARD_MANAGE.authority())
                // US-23 (#299): yatış ve taburcu; hasta araması yatış formu içindir.
                .requestMatchers(HttpMethod.GET, "/api/v1/admissions")
                    .hasAuthority(Permission.ADMISSION_VIEW.authority())
                .requestMatchers(HttpMethod.GET, "/api/v1/admissions/patient-lookup", "/api/v1/admissions/physicians")
                    .hasAuthority(Permission.ADMISSION_MANAGE.authority())
                .requestMatchers(HttpMethod.POST, "/api/v1/admissions", "/api/v1/admissions/*/discharge")
                    .hasAuthority(Permission.ADMISSION_MANAGE.authority())
                // #361: yatış nedeni ve sorumlu hekim yatış sürerken değiştirilir.
                .requestMatchers(HttpMethod.PUT, "/api/v1/admissions/*")
                    .hasAuthority(Permission.ADMISSION_MANAGE.authority())
                // Açıkça tanımlanmamış her yol reddedilir (varsayılan olarak kapalı):
                // anonim istek 401, kimliği doğrulanmış istek 403 alır.
                .anyRequest().denyAll())
            .build();
    }

    /**
     * Personel parola özetleri BCrypt ile doğrulanır. Veritabanı özetleri ön ekli ({@code {bcrypt}$2a$...},
     * README'deki ilk yönetici örneği) veya ön eksiz ({@code $2a$...}) saklayabildiği için ikisi de kabul edilir.
     * Şemanın izin verdiği Argon2 özetleri backend'de desteklenmez; bu hesaplar giriş yapamaz (fail-closed).
     */
    @Bean
    PasswordEncoder passwordEncoder() {
        BCryptPasswordEncoder bcrypt = new BCryptPasswordEncoder();
        DelegatingPasswordEncoder encoder = new DelegatingPasswordEncoder("bcrypt", Map.of("bcrypt", bcrypt));
        encoder.setDefaultPasswordEncoderForMatches(bcrypt);
        return encoder;
    }
}
