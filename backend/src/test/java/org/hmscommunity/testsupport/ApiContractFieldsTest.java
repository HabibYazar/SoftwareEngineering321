package org.hmscommunity.testsupport;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.regex.Pattern;
import org.hmscommunity.appointments.application.WorkingHoursService.RangeInput;
import org.hmscommunity.security.authentication.CurrentSession;
import org.junit.jupiter.api.Test;

/** US-05/US-10: oturum bilgisi ve çalışma saatleri işlemleri {@code api/openapi.yaml} ile aynı alanları kullanır. */
class ApiContractFieldsTest {

    @Test
    void currentSessionMatchesTheContract() {
        assertThat(OpenApiContract.operation("/auth/session", "get")).containsKey("responses");
        assertThat(fields("CurrentSession")).containsExactlyInAnyOrderElementsOf(components(CurrentSession.class));
    }

    @Test
    void workingHoursMatchTheContract() {
        for (String method : List.of("get", "put")) {
            assertThat(OpenApiContract.operation("/staff/{staffMemberId}/working-hours", method)).containsKey("responses");
        }
        assertThat(fields("WorkingHours")).containsExactly("ranges");
        assertThat(fields("WorkingHoursChanges")).containsExactly("ranges", "expectedRanges");
        assertThat(fields("WorkingHoursRange")).containsExactlyInAnyOrderElementsOf(components(RangeInput.class));
    }

    /** Sözleşmedeki saat kalıbı ile hizmetin kuralı aynıdır: çeyrek saate hizalı, 24 saatlik {@code HH:mm}. */
    @Test
    void workingHoursTimePatternAcceptsOnlyQuarterHours() {
        for (String field : List.of("start", "end")) {
            Pattern pattern = Pattern.compile((String) property("WorkingHoursRange", field).get("pattern"));
            assertThat(List.of("00:00", "09:15", "12:30", "23:45")).allMatch(value -> pattern.matcher(value).matches());
            assertThat(List.of("24:00", "9:00", "09:10", "09:00:00")).noneMatch(value -> pattern.matcher(value).matches());
        }
    }

    private static List<String> components(Class<?> type) {
        return Arrays.stream(type.getRecordComponents()).map(component -> component.getName()).toList();
    }

    @SuppressWarnings("unchecked")
    private static List<String> fields(String schema) {
        return List.copyOf(((Map<String, Object>) OpenApiContract.schema(schema).get("properties")).keySet());
    }

    @SuppressWarnings("unchecked")
    private static Map<String, Object> property(String schema, String name) {
        return ((Map<String, Map<String, Object>>) OpenApiContract.schema(schema).get("properties")).get(name);
    }
}
