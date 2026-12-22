package org.hmscommunity.security.audit;

import static org.assertj.core.api.Assertions.assertThat;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.hmscommunity.security.audit.AuditDetailMasker.Change;
import org.hmscommunity.security.audit.AuditDetailMasker.Details;
import org.junit.jupiter.api.Test;

class AuditDetailMaskerTest {

    private static Details describe(String entityType, String json) throws Exception {
        return AuditDetailMasker.describe(entityType, new ObjectMapper().readTree(json));
    }

    @Test
    void operationalChangesShowBothValues() throws Exception {
        Details details = describe("HOSPITAL_BED", "{\"changes\":{\"status\":[\"CLEANING\",\"AVAILABLE\"],\"status_reason\":[\"x\",null]}}");

        assertThat(details.changes()).containsExactly(new Change("status", "CLEANING", "AVAILABLE", false),
            new Change("status_reason", "x", null, false));
        assertThat(AuditDetailMasker.summary(details)).isEqualTo("status: CLEANING -> AVAILABLE; status_reason: x -> empty");
    }

    @Test
    void secretsAndPersonalDataAreNeverShown() throws Exception {
        Details account = describe("USER_ACCOUNT", "{\"changes\":{\"password_hash\":[\"a\",\"b\"],\"username\":[\"old\",\"new\"]}}");
        assertThat(account.changes()).containsExactly(new Change("password_hash", null, null, true), new Change("username", "old", "new", false));

        Details staff = describe("STAFF_MEMBER", "{\"changes\":{\"phone\":[\"1\",\"2\"],\"email\":[\"a\",\"b\"],\"specialty\":[null,\"X\"]}}");
        assertThat(staff.changes()).extracting(Change::masked).containsExactly(true, true, false);

        Details patient = describe("PATIENT", "{\"changes\":{\"last_name\":[\"SyntheticOld\",\"SyntheticNew\"],\"version\":[1,2]}}");
        assertThat(patient.changes()).containsExactly(new Change("last_name", null, null, true), new Change("version", "1", "2", false));
        assertThat(AuditDetailMasker.summary(patient)).doesNotContain("Synthetic").contains("last_name: hidden");
    }

    @Test
    void deletedRowsFieldListsAndOtherInformationAreKept() throws Exception {
        Details details = describe("PATIENT", "{\"deleted\":{\"first_name\":\"Synthetic\"},\"fields\":[\"address\"],\"reason\":\"text\",\"patientId\":\"p1\"}");

        assertThat(details.changes()).containsExactly(new Change("first_name", null, null, true));
        assertThat(details.fields()).containsExactly("address");
        assertThat(details.information()).extracting(item -> item.name() + " " + item.value() + " " + item.masked())
            .containsExactly("reason null true", "patientId p1 false");
        assertThat(AuditDetailMasker.describe("PATIENT", null).changes()).isEmpty();
    }
}
