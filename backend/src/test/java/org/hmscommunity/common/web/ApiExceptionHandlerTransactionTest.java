package org.hmscommunity.common.web;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;
import org.postgresql.util.PSQLException;
import org.postgresql.util.ServerErrorMessage;
import org.springframework.http.HttpStatus;
import org.springframework.http.ProblemDetail;
import org.springframework.http.ResponseEntity;
import org.springframework.transaction.TransactionSystemException;

/** V13 ertelenmiş kısıt tetikleyicisinin commit anında fırlattığı HB005 hatasının 409'a çevrildiğini doğrular. */
class ApiExceptionHandlerTransactionTest {

    @Test
    void deferredCommitEncounterStateConflictIsTranslatedTo409() throws Exception {
        ApiExceptionHandler handler = new ApiExceptionHandler();
        // ServerErrorMessage ayrıştırıcısı S/C/M alanlarını bekler; C=SQLSTATE, M=mesaj.
        PSQLException psql = new PSQLException(
            new ServerErrorMessage("CHB005\0MENCOUNTER_STATE_CONFLICT\0"));
        TransactionSystemException commitFailure = new TransactionSystemException("Could not commit JDBC transaction", psql);

        ResponseEntity<ProblemDetail> response = handler.handleDataAccess(commitFailure);

        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.CONFLICT);
        assertThat(response.getBody()).isNotNull();
        assertThat(response.getBody().getProperties()).containsEntry("code", "ENCOUNTER_STATE_CONFLICT");
    }
}
