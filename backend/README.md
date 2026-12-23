# HMS Community backend

Spring Boot 3.5 / Java 21 modular monolith. The schema is owned by the Data workstream
(`src/main/resources/db/migration`, see `docs/database/README.md`); the backend only applies it with Flyway.

## Database configuration

| Variable | Purpose |
|---|---|
| `HMS_DB_URL` | JDBC URL, e.g. `jdbc:postgresql://db:5432/hms_community`. When unset, the backend starts without a database and every login/patient operation answers `503 INTEGRATION_PENDING` (fail-closed). |
| `HMS_DB_USER` / `HMS_DB_PASSWORD` | Runtime login. Never a superuser: a member of the least-privilege role `hms_app` only (in `compose.yaml`: `hms_backend`, created by the one-shot service `db-init`). |
| `HMS_DB_MIGRATION_USER` / `HMS_DB_MIGRATION_PASSWORD` | Optional separate owner for Flyway migrations when the backend migrates itself (defaults to the runtime login). Not used in `compose.yaml`. |
| `HMS_FLYWAY_LOCATIONS` | Defaults to `classpath:db/migration` (schema only). Add `classpath:db/seed` for the synthetic local-demo data when the backend migrates itself; in `compose.yaml` the `migrate` service loads both directories. |
| `HMS_BOOTSTRAP_ADMIN_USERNAME` / `HMS_BOOTSTRAP_ADMIN_PASSWORD` | Optional. When both are set and no administrator exists, the first administrator is created on startup through `security_bootstrap_admin(...)`; otherwise nothing changes. The password (12 characters to 72 bytes) is stored only as a BCrypt hash and never logged. Works only when the runtime login may execute that function (not with an `hms_app` login); in `compose.yaml` the same variables go to `db-init` instead. |

Outside compose, Flyway runs on startup. A database whose schema was applied manually with `psql` has no
`flyway_schema_history` table and must be baselined (or recreated, for the local demo) before the backend can start.

No credentials are created by the migrations. The first administrator is created either by the bootstrap
variables above or manually with `security_bootstrap_admin(...)` as described in `docs/database/README.md` §1
(the function is revoked from `PUBLIC`, so a least-privilege `hms_app` runtime login must use the migration user).

## Local Docker stack

```bash
cp .env.example .env    # set HMS_BOOTSTRAP_ADMIN_USERNAME / HMS_BOOTSTRAP_ADMIN_PASSWORD for the first start
docker compose up --build -d
```

Start order: `db` → `migrate` (one-shot: Flyway 11.7.2, `db/migration` + `db/seed`, as the database superuser) →
`db-init` (one-shot: the runtime login `HMS_APP_DB_USER` and, if requested, the first administrator; `db/setup`) →
`backend` → `frontend`. The backend receives only the least-privilege runtime login (`SPRING_FLYWAY_ENABLED=false`);
the superuser password stays with the two one-shot services. Both run again on every start and change nothing that
is already in place, so an existing `hms_postgres` volume keeps its data. Their output: `docker compose logs migrate db-init`.

The UI is served on `http://localhost:${HMS_HTTP_PORT:-80}`; the backend is published only on
`127.0.0.1:${HMS_BACKEND_PORT:-8080}` (for the Vite dev proxy) and the database is not published. Nginx resolves the
backend at request time and the frontend starts only after the backend health check passes. Data stays in the
`hms_postgres` volume; `docker compose down` keeps it (never add `-v` unless you intend to delete the local demo data).
If a port is busy (for example an older stack still publishing 8080), set `HMS_HTTP_PORT` / `HMS_BACKEND_PORT` in `.env`.

## Sprint 3: appointments and medical records

The contract is `api/openapi.yaml`. All routes below are under `/api/v1` and deny-by-default.

| Issue | Endpoints | Permission (initial role) |
|---|---|---|
| #185 US-11 | `GET /appointments/available-slots`, `POST /appointments` | `APPOINTMENT_CREATE` (Receptionist) |
| #176 US-12 | `POST /appointments/{id}/cancel` | `APPOINTMENT_CANCEL` (Receptionist) |
| #98 US-13 | `POST /appointments/{id}/reschedule` | `APPOINTMENT_RESCHEDULE` (Receptionist) |
| #103 US-14 | `GET /appointments` | `APPOINTMENT_VIEW_OWN` (Physician: own schedule only), `APPOINTMENT_VIEW` (Receptionist) |
| #108 US-15 | `POST /encounters`, `PATCH /encounters/{id}` | `ENCOUNTER_MANAGE` (Physician; assigned physician only) |
| #119 US-17.1 | `GET/PUT /encounters/{id}/clinical-note`, `GET /icd10-codes` | `CLINICAL_RECORD_VIEW`, `CLINICAL_NOTE_EDIT` (Physician; writing only for the assigned physician) |
| #126 US-17.2 | `GET/PUT /patients/{id}/medical-history` | `CLINICAL_RECORD_VIEW`, `CLINICAL_RECORD_EDIT` (Physician) |
| #133 US-17.3 | `GET/POST /patients/{id}/medications`, `PUT .../{medicationId}`, `GET/POST /patients/{id}/reports`, `GET .../{reportId}`, `GET .../{reportId}/file` | `CLINICAL_RECORD_VIEW`, `CLINICAL_RECORD_EDIT` (Physician) |
| #141 US-18 | `GET /patients/{id}/examinations` | `CLINICAL_RECORD_VIEW` (Physician and Administrator) |

Administrator holds every permission by the V1 rule, but rules tied to a person still apply: an administrator
cannot write another physician's examination note and cannot author a medical report.

Migrations V6–V9 are additive (V1–V5 are unchanged) and contain no personal data:

- **V6** working hours, appointments. A slot is exactly 15 minutes on the quarter-hour grid, so the partial unique
  index `uq_appointments_active_slot (physician_id, starts_at) WHERE status <> 'CANCELLED'` rules out every overlap,
  also between concurrent requests.
- **V7** medical history and allergies, the EMR audit trigger (field names only, never medical content).
- **V8** clinical notes, ICD-10 catalogue and the **minimal `encounters` table US-17.1 depends on**. Starting and
  completing an examination belongs to US-15 (#108) and is *not* implemented here; the header of V8 lists the
  contract US-15 has to follow (appointment and encounter change in one transaction, appointment locked first).
- **V9** medications, medical reports and PDF attachments (`docs/adr/0005-medical-report-storage.md`).

They cover the needs of the open data issues #183, #102, #117, #124 and #131. If those issues deliver their own
migrations, reconcile them with V6–V9 instead of adding the tables twice. Uploads are limited to 5 MiB
(`spring.servlet.multipart`), and `frontend/nginx.conf` allows 6 MiB bodies on `/api/`.

The optional `db/seed` directory additionally contains synthetic working hours (`R__us11_...`) and a small demo
ICD-10 subset (`R__us17_...`, not the approved subset of #117). The `R__us99_...` files fill the other sections for
a local demonstration (hospital activity, laboratory, patient records); Flyway runs them in this order of their names.

## Final sprint: roles, booking rules, administration and inpatient care

| Issue | Change | Permission (initial roles) |
|---|---|---|
| #323 US-02 | Role `Doctor` (V21): Physician's permissions, physician category everywhere | – |
| #305 US-11/13 | Booking or moving a patient onto a time with another active appointment: 409 `PATIENT_ALREADY_BOOKED` | unchanged |
| #302 US-15 | `PATCH /encounters/{id}` needs a saved note with a diagnosis: 409 `DIAGNOSIS_REQUIRED` | unchanged |
| #304 US-15/18 | Starting a later-day appointment: 409 `FUTURE_APPOINTMENT`; history `visitDate` = appointment start | unchanged |
| #167 US-05 | Staff, role-permission and department endpoints documented; Turkish-safe duplicate department check | `STAFF_ACCOUNT_MANAGE`, `ROLE_PERMISSION_MANAGE`, `DEPARTMENT_MANAGE` (Administrator) |
| #154 US-04 | `GET /audit-events` filters whole Europe/Istanbul days; usernames typed with `İ/ı` match | `AUDIT_LOG_VIEW` (Administrator) |
| #168 US-22 | `GET /wards`: bed `status`, `statusReason`, `statusChangedAt`, `statusCounts`, `total` (`occupied` kept) | `WARD_OCCUPANCY_VIEW` (Physician, Doctor, Nurse, Receptionist) |
| #315 US-24 | `POST /wards`, `PUT /wards/{id}`, `POST /wards/{id}/beds`, `PUT/DELETE /beds/{id}`, `PUT /beds/{id}/status`, `GET /beds/cleaning` | `WARD_MANAGE` (Administrator), `BED_STATUS_MANAGE` (Nurse), `BED_CLEANING_COMPLETE` (Cleaning Staff) |
| #299 US-23 | `GET/POST /admissions`, `POST /admissions/{id}/discharge`, `GET /admissions/patient-lookup` | `ADMISSION_VIEW` (+Receptionist), `ADMISSION_MANAGE` (Physician, Doctor, Nurse) |
| #320 US-25 | `GET/POST /shifts`, `PUT/DELETE /shifts/{id}`; free slots and booking include shifts | `DEPARTMENT_MANAGE` (Administrator) |

**V21 coordination.** #323 says the data workstream's V21 is ready but not merged; it is not on any remote branch.
`V21__doctor_role.sql` implements the contract described in #323 (`roles.is_physician`, role 8 `Doctor` with the
Physician's permissions, physician-category checks in the department rules, the `doctors` view and
`hms_is_physician`). Only one V21 may be merged: keep this one or replace it with the data workstream's file, which
must provide `roles.is_physician`, because the backend reads it. A database that already applied one V21 cannot
switch to the other without a repair.

## Tests

```bash
mvn -B clean verify
```

Without further configuration the PostgreSQL integration tests (`Postgres*Test`, tag `postgres`) are **skipped**
and only the database-less suite runs. To run them, point these variables at a **disposable** PostgreSQL 17 server
with ICU support (never a shared or production server); each run creates a new database `hms_it_<timestamp>_<random>`,
migrates it (schema and the synthetic `db/seed` directory), connects the application through a separate `hms_app`
login and seeds synthetic accounts:

```bash
export HMS_TEST_DB_URL=jdbc:postgresql://localhost:55432/postgres   # server URL, no query parameters
export HMS_TEST_DB_USER=<superuser of the disposable server>
export HMS_TEST_DB_PASSWORD=<its password>
mvn -B clean verify
```

The Data workstream's SQL acceptance tests run separately against a freshly migrated database:
`psql -X -v ON_ERROR_STOP=1 -f db-tests/schema_tests.sql`.
