package org.hmscommunity.common.persistence;

import java.time.ZoneId;
import org.hmscommunity.common.HospitalTime;
import org.springframework.stereotype.Repository;

/** Saat dilimini tek doğruluk kaynağından ({@code hms_hospital_time_zone()}, V6) okur. */
@Repository
class JdbcHospitalTime implements HospitalTime {

    private final DatabaseAccess database;

    JdbcHospitalTime(DatabaseAccess database) {
        this.database = database;
    }

    @Override
    public ZoneId zone() {
        return ZoneId.of(database.jdbc().sql("SELECT hms_hospital_time_zone()").query(String.class).single());
    }
}
