package org.hmscommunity.testsupport;

import java.time.Clock;
import java.util.Optional;
import org.hmscommunity.common.HospitalTime;
import org.hmscommunity.staff.PhysicianIdentity;
import org.hmscommunity.staff.StaffIdentity;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Primary;

/**
 * Veritabanısız testlerde kalıcılık portlarının yerine geçen test dublörleri.
 * Üretimdeki geçici uygulamalar {@code @Fallback} olduğundan buradaki bean'ler otomatik olarak tercih edilir;
 * PostgreSQL adaptörleri de aynı mekanizmayla devreye girer.
 */
@TestConfiguration(proxyBeanMethods = false)
public class TestDoublesConfiguration {

    @Bean
    InMemoryStaffAccountDirectory inMemoryStaffAccountDirectory() {
        return new InMemoryStaffAccountDirectory();
    }

    @Bean
    InMemoryStaffSessionStore inMemoryStaffSessionStore(Clock clock) {
        return new InMemoryStaffSessionStore(clock);
    }

    @Bean
    InMemoryOwnPasswordStore inMemoryOwnPasswordStore(InMemoryStaffAccountDirectory accounts, InMemoryStaffSessionStore sessions) {
        return new InMemoryOwnPasswordStore(accounts, sessions);
    }

    @Bean
    RecordingAuditEventStore recordingAuditEventStore() {
        return new RecordingAuditEventStore();
    }

    @Bean
    InMemoryPatientRepository inMemoryPatientRepository() {
        return new InMemoryPatientRepository();
    }

    /** JDBC adaptörü veritabanısız bağlamda da bean olduğundan (503 döner) dublör açıkça öncelikli kılınır. */
    @Bean
    @Primary
    InMemoryAppointmentRepository inMemoryAppointmentRepository() {
        return new InMemoryAppointmentRepository();
    }

    @Bean
    @Primary
    InMemoryMedicalHistoryRepository inMemoryMedicalHistoryRepository() {
        return new InMemoryMedicalHistoryRepository();
    }

    @Bean
    @Primary
    InMemoryEncounters inMemoryEncounters(InMemoryAppointmentRepository appointments, InMemoryClinicalNotes notes) {
        return new InMemoryEncounters(appointments, notes::hasSavedDiagnosis);
    }

    @Bean
    @Primary
    InMemoryClinicalNotes inMemoryClinicalNotes() {
        return new InMemoryClinicalNotes();
    }

    @Bean
    @Primary
    InMemoryExaminationHistoryRepository inMemoryExaminationHistoryRepository(
            InMemoryEncounters encounters, InMemoryClinicalNotes notes) {
        return new InMemoryExaminationHistoryRepository(encounters, notes);
    }

    @Bean
    @Primary
    InMemoryMedications inMemoryMedications() {
        return new InMemoryMedications();
    }

    @Bean
    @Primary
    InMemoryMedicalReports inMemoryMedicalReports() {
        return new InMemoryMedicalReports();
    }

    @Bean
    @Primary
    HospitalTime istanbulTime() {
        return () -> InMemoryAppointmentRepository.ZONE;
    }

    /** Veritabanısız hesapların personel kaydı yoktur; hiçbir hesap bir hekime bağlanmaz. */
    @Bean
    @Primary
    PhysicianIdentity unlinkedPhysicianIdentity() {
        return accountId -> Optional.empty();
    }

    @Bean
    @Primary
    StaffIdentity unlinkedStaffIdentity() {
        return accountId -> Optional.empty();
    }
}
