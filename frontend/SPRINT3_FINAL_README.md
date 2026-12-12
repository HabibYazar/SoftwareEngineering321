# SENG 321 — HMS Community Sprint 3 and Final Sprint frontend

The original Sprint 3 implementation used worktree `SoftwareEngineering321-Sprint3-Final`, branch `feature/sprint3-final-frontend` and baseline `c167151a92de0fed7684c28b3f33f6e6e627d9e0`. Implementation and integration owner is Arda Servet Usta. [Backend baseline PR #271](https://github.com/HabibYazar/SoftwareEngineering321/pull/271) · [Merged frontend PR #272](https://github.com/HabibYazar/SoftwareEngineering321/pull/272)

The issue inventory uses the GitHub [product backlog](../docs/sprint-1/backlog.md), parent acceptance criteria, [SRS](../docs/SRS.md), [refined backlog](../docs/sprint-2/refined-backlog.md), [RACI V5](../docs/sprint-1/raci.md) and [Sprint 2 integration report](../docs/sprint-2/README.md). At inspection, the 17 frontend issues and their 17 parents had zero comments. Backend availability was checked against the controllers, services, security matchers and V6–V9 migrations as well as [OpenAPI](../api/openapi.yaml).

## Sprint 3 final HTTP integration

The dedicated `SoftwareEngineering321-Sprint3-Final-Integration` worktree started clean on `feature/sprint3-complete-frontend-integration` at `18c3a98457547de9fd2bd9454a5c92359c583199`. The matching PR #288 head is one commit ahead of `develop` at `38e4724c8b3dafe568fc09eb74dfa0d8cc77889e`. The snapshot includes #272, #282, V13 and SRS 1.2. [Backend PR #288](https://github.com/HabibYazar/SoftwareEngineering321/pull/288)

- A Physician opens an appointment in **Today’s schedule**. HTTP mode supports Scheduled → In examination → Completed. On reopening, the frontend resolves the encounter through the selected patient's history by exact appointment, patient and physician IDs. A conflicting or uncertain start checks that history before offering a retry. Clinical data remains in memory. Mock Waiting and check-in remain in the explicit development demo.
- The existing editor uses the real encounter ID for its note. Complete examination is unavailable during a pending save and while edits remain unsaved. Completion reloads the note as read-only. The editor preserves retired ICD-10 codes in saved notes. The current Java service rejects every submitted inactive code, including an unchanged retired code. To save an edit under this backend, the Physician must explicitly choose an active code or clear the code and retain a free-text diagnosis.
- **Previous examinations** lists completed visits newest first using the hospital date, physician, diagnosis, status and note availability. Opening a history detail requests its note when available. Physician and Administrator can use **Show previous examinations** in the existing patient profile. Administrator can reach this from the usual **Edit profile** result while historical notes stay read-only. Receptionist retains demographic editing access. Clinical history permission is enforced independently from demographic permissions and note writes.
- Report upload maps HTTP 400 `VALIDATION_FAILED` with field `file` and code `InvalidPdf` to “The file must be a complete PDF document.” Other field errors use the existing safe feedback. [Integration check #234](https://github.com/HabibYazar/SoftwareEngineering321/issues/234#issuecomment-7473669381)

All 178 frontend tests, TypeScript verification and the production build passed. The full frontend source coverage run includes 66 executable TS and 36 TSX files. Live integration remains pending until a separate Docker environment is available and explicitly approved. No containers, migrations or test database records were created. [Technology and verified versions](docs/TECH_STACK.md#node-coverage)

### Isolated live verification plan

1. Use a unique Docker Compose project name, unused loopback HTTP and backend ports, and a test-only environment file. Check the effective service configuration and confirm the project will use a fresh project-scoped `hms_postgres` volume without mounting an existing volume. Start the existing Compose stack only after approval. Verify that Flyway V13 and the synthetic seeds applied and that the backend health check passes.
2. As Receptionist, find or create a synthetic patient and book two appointments for the assigned Physician, including one for today. Leave the other visit available to verify that history recovery uses the correct appointment. Use separate signed-in sessions when verifying concurrent operations.
3. As the assigned Physician, find the appointment under **Today’s schedule** and start it. Verify that the POST sends the appointment ID and returns a different encounter ID. Confirm that cancelled rows and another physician's appointments cannot be started. Use a second session to verify duplicate-start reconciliation.
4. Enter complaint, findings and an ICD-10 or free-text diagnosis. Check required fields, save, reload and sign in again if needed. Reopen the same appointment and verify the note and encounter ID by inspecting the requests. Exercise failed and pending saves and verify that completion waits for a successful save or an explicit discard.
5. Complete the examination and verify that the PATCH uses the same encounter ID. Reopen the note and verify read-only controls and saved values. Check that the completed appointment stays completed after reloading.
6. Open the patient's history as Physician and Administrator. Verify newest-first completed visits, physician, date, diagnosis and on-demand read-only note details. Verify that Receptionist and other unauthorized roles cannot load clinical history or note content. Verify that Administrator cannot write a clinical note.
7. As Receptionist, verify that the completed row offers neither Cancel nor Reschedule. In the isolated test environment, submit both requests directly for that completed appointment, using a valid future slot for the reschedule request. Expect HTTP 409 and verify that the appointment and encounter remain completed.
8. As Physician, upload and download a valid synthetic PDF. Upload an incomplete PDF and verify the specific message and the absence of a new report. Repeat booking, cancellation, rescheduling, daily schedule, medical history/allergy and medication/report workflows using synthetic records. Verify both themes and keyboard and narrow-screen behavior using the existing layouts.
9. Record each observed check and stop only the isolated project's containers if needed. Preserve its volume and all existing volumes.

Backend follow-ups are the Administrator grant in the clinical-note GET OpenAPI description, marking `patientId`, `physicianId` and `startedAt` as required on the Encounter schema, and independent evidence for the specific V13 deferred PostgreSQL commit-failure scenario. The retired ICD-10 behavior above also needs a backend change to support preserving the code across edits as DR-17.1.3 describes. Live backend checks and story acceptance remain pending.

## Physician patient access and cancelled schedule rows

This update uses `C:\Users\ardas\Projects\SoftwareEngineering321-Sprint3-Role-Polish` on `feature/sprint3-frontend-role-polish`. Its baseline `ad8f9a90795590379081bf9607142fe80367c628` matched GitHub `develop` at verification and includes PRs #272 and #278. [Verified baseline](https://github.com/HabibYazar/SoftwareEngineering321/commit/ad8f9a90795590379081bf9607142fe80367c628)

- **US-02 / V12** gives Physician **Search patients** and the read-only profile at `#/patients/view/<uuid>`. The page shows the API’s saved details, including the birth date and both international phone values, and returns to the current search. Administrator and Receptionist retain registration and the original edit links. The frontend applies separate read and write grants at the route and profile service. The Spring Security and PostgreSQL grants still decide server access. [US-02 #130](https://github.com/HabibYazar/SoftwareEngineering321/issues/130) · [Frontend #135](https://github.com/HabibYazar/SoftwareEngineering321/issues/135) · [V12 PR #278](https://github.com/HabibYazar/SoftwareEngineering321/pull/278)
- **US-14** keeps the signed-in physician’s cancelled appointments in chronological order with a muted row and a readable **Cancelled** label. The same clinical record button remains available. Cancelled appointments cannot start or complete an examination. The table keeps its responsive scrolling, both themes and system colors in forced-colors mode. [US-14 #101](https://github.com/HabibYazar/SoftwareEngineering321/issues/101) · [Frontend #104](https://github.com/HabibYazar/SoftwareEngineering321/issues/104) · [Product Owner feedback #234](https://github.com/HabibYazar/SoftwareEngineering321/issues/234#issuecomment-7344196719)
- **US-18** allows Physician and Administrator to view clinical notes. Encounter discovery and the patient examination list were pending at the role-polish snapshot and are covered in the final integration above. [US-18 #138](https://github.com/HabibYazar/SoftwareEngineering321/issues/138) · [Lifecycle #108](https://github.com/HabibYazar/SoftwareEngineering321/issues/108) · [History API #141](https://github.com/HabibYazar/SoftwareEngineering321/issues/141)

All 156 baseline scenarios and nine new scenarios passed. `npm run build` passed with the existing main-chunk size warning. Node reports 98.81% line, 92.25% branch and 97.35% function coverage for its default file set. The expanded run reports 89.70%, 92.22% and 97.33% across the 66 `.ts` files below `src`. Repeated expanded runs reported branch coverage between 92.22% and 92.29%. Both reports omit TSX. The package versions in section A were rechecked against the installed frontend tree. [Coverage scope](docs/TECH_STACK.md#node-coverage) · [Manual browser steps](README.md#manual-browser-checks)

The role-polish tests used synthetic records and controlled HTTP responses. The current live verification plan uses a disposable Spring Boot/PostgreSQL environment with V13 and role-specific synthetic accounts.

## A. Technology stack

| Component | Verified locally | Repository declaration or container image |
| --- | --- | --- |
| Node.js | `26.13.1` | README requires `22.18+`. Frontend build image uses `node:22-alpine` |
| npm | `11.20.0` | Lockfile format v3. No separate CLI version pin |
| React | `19.3.1` | `^19.2.0` in the manifest, `19.3.1` in the lockfile |
| React DOM | `19.3.1` | `^19.2.0` in the manifest, `19.3.1` in the lockfile |
| Phone numbering | `libphonenumber-js 1.13.17` | Exact version in the manifest and lockfile, full metadata |
| Calendar control | `react-day-picker 10.0.2` | Exact version in the manifest and lockfile |
| TypeScript | `5.9.3` | `~5.9.0` in the manifest, `5.9.3` in the lockfile |
| Vite | `7.3.8` | `^7.1.0` in the manifest, `7.3.8` in the lockfile |
| Vite React plugin | `5.2.0` | `^5.0.0` in the manifest, `5.2.0` in the lockfile |
| React typings | `@types/react 19.3.0` and `@types/react-dom 19.3.0` | Both `^19.2.0` in the manifest, both `19.3.0` in the lockfile |
| Java | Temurin OpenJDK `25.0.1+8-LTS` | Java `21` in `backend/pom.xml`. Runtime image `eclipse-temurin:21-jre` |
| Spring Boot | Declared version verified in the POM | `3.5.16` |
| Maven | CLI unavailable on PATH | Build image `maven:3.9-eclipse-temurin-21`. Image tag gives the series |
| PostgreSQL | CLI unavailable on PATH | Compose image `postgres:17-alpine`. Image tag gives the major version |
| OpenAPI | Document checked locally | Standard `3.1.0`, API document version `0.1.0` |
| Docker / Compose / Nginx | Docker CLI unavailable on PATH. Compose runtime unverified | Frontend runtime image `nginx:1.29-alpine`. Image tags are repository declarations |

The direct frontend packages above are the complete manifest dependency list. The installed Windows transitive tree and its matching lockfile versions are documented at the end. The existing CSS is plain CSS with shared tokens, responsive workspace layout, one light theme and one dark theme. New screens use the existing cards, buttons, fields, table styles and alerts. `src/sprintWorkflows/sprint.css` scopes spacing, textarea resizing and table overflow to the new pages.

## B. Frontend issue inventory

The browser paths are hash routes. Service interfaces are in `appointments/model.ts`, `clinicalRecords/model.ts`, `sprintWorkflows/model.ts`, and the existing `admin/audit/model.ts` and `admin/staff/model.ts`. `mockSprintServices.ts` implements the appointment, clinical record, examination, working-hours, lab and ward demo services. Each row identifies the applicable interface. `Sprint tests` below refers to `tests/sprint-workflows.test.mjs`.

| Story / frontend issue / parent | Sprint / priority / role | Screen and route | Service and acceptance coverage | Delivery and test evidence |
| --- | --- | --- | --- | --- |
| US-11 [#188](https://github.com/HabibYazar/SoftwareEngineering321/issues/188) · [#181](https://github.com/HabibYazar/SoftwareEngineering321/issues/181) | Sprint 3 · Must · Receptionist | `AppointmentsPage` and patient/slot pickers, `/appointments` | `AppointmentService`. Find existing patient, filter clinicians by department, book only server-offered future 15-minute slots, show confirmation and conflicts | HTTP integrated. Sprint tests cover contracts, unknown patients, past slots and concurrent booking |
| US-12 [#178](https://github.com/HabibYazar/SoftwareEngineering321/issues/178) · [#174](https://github.com/HabibYazar/SoftwareEngineering321/issues/174) | Sprint 3 · Must · Receptionist | `AppointmentsPage`, `/appointments` | `AppointmentService`. Select doctor/date, confirm cancellation of scheduled rows, reload appointments and availability | HTTP integrated. Sprint tests cover cancellation, released slots, repeated attempts and completed guard |
| US-13 [#99](https://github.com/HabibYazar/SoftwareEngineering321/issues/99) · [#97](https://github.com/HabibYazar/SoftwareEngineering321/issues/97) | Sprint 3 · Should · Receptionist | `AppointmentsPage` rescheduling form, `/appointments` | `AppointmentService`. Keep clinician and patient, show previous and new times, use available slots, preserve original on failure | HTTP integrated. Sprint tests cover exact payload, collision and retention |
| US-14 [#104](https://github.com/HabibYazar/SoftwareEngineering321/issues/104) · [#101](https://github.com/HabibYazar/SoftwareEngineering321/issues/101) | Sprint 3 · Must · Physician | `PhysicianSchedulePage`, `/schedule/today` | `AppointmentService`. Own daily schedule, chronological patient/time/status and loading/empty/error feedback | HTTP integrated. Sprint tests verify request scope, chronological order and unauthorized access |
| US-15 [#109](https://github.com/HabibYazar/SoftwareEngineering321/issues/109) · [#106](https://github.com/HabibYazar/SoftwareEngineering321/issues/106) | Sprint 3 · Must · Physician | `PhysicianSchedulePage`, `/schedule/today` | `EncounterService`. Assigned Physician starts scheduled appointments and completes active encounters. Demo also supports Waiting | HTTP contract, identity recovery, transition and permission tests. Live verification pending |
| US-17.1 [#120](https://github.com/HabibYazar/SoftwareEngineering321/issues/120) · [#116](https://github.com/HabibYazar/SoftwareEngineering321/issues/116) | Sprint 3 · Must · Physician | `ClinicalNoteEditor`, `/schedule/today` | `ClinicalRecordsService`. Complaint, findings, ICD-10 or free-text diagnosis, saved state, unsaved warning and read-only after completion | Note and catalog HTTP tests and read-only markup checks. Live verification pending |
| US-17.2 [#127](https://github.com/HabibYazar/SoftwareEngineering321/issues/127) · [#123](https://github.com/HabibYazar/SoftwareEngineering321/issues/123) | Sprint 3 · Must · Physician | `MedicalHistoryPanel`, `/schedule/today` | `ClinicalRecordsService`. Chronic conditions, illnesses, surgeries, allergy types, prominent drug warnings and optimistic version | HTTP integrated by patient ID from schedule. Sprint tests cover unknown allergy status, duplicates, validation and stale updates |
| US-17.3 [#134](https://github.com/HabibYazar/SoftwareEngineering321/issues/134) · [#129](https://github.com/HabibYazar/SoftwareEngineering321/issues/129) | Sprint 3 · Should · Physician | `MedicationPanel` and `ReportPanel`, `/schedule/today` | `ClinicalRecordsService`. Current/past medication and start/end dates, create and view reports in chronological order, select/download PDF | HTTP integrated by patient ID. Sprint tests cover date rules, version conflicts, text/multipart contracts and synthetic PDF workflow |
| US-18 [#142](https://github.com/HabibYazar/SoftwareEngineering321/issues/142) · [#138](https://github.com/HabibYazar/SoftwareEngineering321/issues/138) | Sprint 3 · Should · Physician, Administrator | `PreviousExaminations` in the schedule and patient profile | `EncounterService`. Newest-first completed visits, dates, physician, diagnosis and read-only note details | History contract, ordering, empty state and permission tests. Live verification pending |
| US-04 [#157](https://github.com/HabibYazar/SoftwareEngineering321/issues/157) · [#152](https://github.com/HabibYazar/SoftwareEngineering321/issues/152) | Final · Should · Administrator | Existing `AuditLogsPage`, `/admin/audit-logs` | Existing `AuditService` and `mockAuditService.ts`. Actor, action/date filters and readable times, roles, targets and outcomes | Mock only. Audit read API pending. `admin-demo.test.mjs` covers filters and route restrictions |
| US-05 [#169](https://github.com/HabibYazar/SoftwareEngineering321/issues/169) · [#163](https://github.com/HabibYazar/SoftwareEngineering321/issues/163) | Final · Should · Administrator | Existing `StaffManagementPage`, `StaffForm` and `StaffSettings`, `/admin/staff` | Existing `StaffManagementService` and `mockStaffManagementService.ts`. Accounts, role changes, simulated reset, demo permission matrix, add department, assign doctors and protect current/last administrator | Partial story. Admin interaction is mock tested. Enforcing account deactivation at sign-in, password reset delivery and real permission writes depend on backend and existing authentication policy |
| US-10 [#198](https://github.com/HabibYazar/SoftwareEngineering321/issues/198) · [#192](https://github.com/HabibYazar/SoftwareEngineering321/issues/192) | Final · Could · Administrator | `WorkingHoursPage`, `/admin/working-hours` | `WorkingHoursService`. Per-doctor weekly ranges, quarter-hour validation, reject overlaps, show saved schedule and use it for demo availability | Mock only. Admin working-hours API and authority pending. Sprint tests cover validation and availability |
| US-16 [#113](https://github.com/HabibYazar/SoftwareEngineering321/issues/113) · [#111](https://github.com/HabibYazar/SoftwareEngineering321/issues/111) | Final · Could · Receptionist | `AppointmentsPage`, `/appointments` | `ExaminationService`. Scheduled same-day patient becomes Waiting and appears in physician schedule | Mock only. Actual state, transition permission and API pending. Sprint tests cover duplicate check-in and cross-role visibility |
| US-19 [#149](https://github.com/HabibYazar/SoftwareEngineering321/issues/149) · [#144](https://github.com/HabibYazar/SoftwareEngineering321/issues/144) | Final · Must · Physician | `ExaminationLaboratory`, `/schedule/today` | `LaboratoryService`. Select catalog test while encounter is active, show Requested and block duplicate pending tests | Mock only. Order API planned and catalog contract pending. Sprint tests cover invalid catalog code, duplicates and active encounter |
| US-20 [#155](https://github.com/HabibYazar/SoftwareEngineering321/issues/155) · [#151](https://github.com/HabibYazar/SoftwareEngineering321/issues/151) | Final · Must · LabTechnician | `LaboratoryPage`, `/laboratory/worklist` | `LaboratoryService`. Patient/test worklist, units/ranges, valid result and Completed status with flags | Mock only. Result write API planned and worklist contract pending. Sprint tests cover invalid and duplicate values |
| US-21 [#161](https://github.com/HabibYazar/SoftwareEngineering321/issues/161) · [#158](https://github.com/HabibYazar/SoftwareEngineering321/issues/158) | Final · Must · Physician | `ExaminationLaboratory`, `/schedule/today` | `LaboratoryService`. Results scoped to patient and encounter, units, range and explicit flags | Mock only. Per-order API planned and encounter-scoped discovery contract pending. Sprint tests cover order/result join and rejected mismatched patient |
| US-22 [#170](https://github.com/HabibYazar/SoftwareEngineering321/issues/170) · [#164](https://github.com/HabibYazar/SoftwareEngineering321/issues/164) | Final · Could · Administrator in demo | `WardOccupancyPage`, `/wards/occupancy` | `WardService`. Bed status by ward and derived occupied, available and total counts | Mock only. API and approved ward role matrix pending. Sprint tests cover totals and role denial |

US-23 admission and discharge remain outside scope.

## C. Frontend-to-API mapping

**IMPLEMENTED API** means a controller, service and HTTP security mapping were verified in source. **PLANNED API** means the shared OpenAPI documents an operation without an exposed implementation at this baseline. **CONTRACT PENDING** means an approved shared contract is missing. **HTTP INTEGRATED** means the application is wired to the actual HTTP contract with stubbed frontend contract tests. **MOCK ONLY** means the workflow uses synthetic data in development. **BLOCKED** identifies a missing prerequisite for the real workflow. Live E2E is **NOT TESTED**.

Service files are relative to `frontend/src`. The mock-service rows marked `sprintWorkflows/model.ts` use `sprintWorkflows/mockSprintServices.ts` during development.

| User Story | UI Page | Route | Service File | HTTP Method | API Endpoint | Request/Response Model | Backend Status | Integration Status |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| US-01 / US-02 | Staff sign in | `/login` | `auth/httpAuthService.ts` | POST | `/api/v1/auth/login` | `LoginRequest` → `LoginResponse` with role, Bearer and expiry | IMPLEMENTED API | Existing HTTP INTEGRATED |
| US-01 / US-02 | Sign out | Workspace shell | `auth/httpAuthService.ts` | POST | `/api/v1/auth/logout` | Bearer → 204 | IMPLEMENTED API | Existing HTTP INTEGRATED |
| US-02 | Permission checks | Protected routes | `auth/authorizedRequest.ts` | Per operation | No separate role endpoint | Login role, server-side permissions, 401/403 | IMPLEMENTED API enforcement | Existing HTTP INTEGRATED |
| US-06 | Patient registration | `/patients/register` | `patients/httpRegistrationService.ts` | POST | `/api/v1/patients` | `NewPatient` → `Patient` | IMPLEMENTED API | Existing HTTP INTEGRATED |
| US-07 / US-11 | Patient search / book | `/patients/search` / `/appointments` | `patients/search/httpSearchService.ts` | GET | `/api/v1/patients?nationalId=…` or `?name=…` | One search parameter → `Patient[]` | IMPLEMENTED API | Existing HTTP INTEGRATED, reused for booking |
| US-08 | Patient profile | `/patients/edit/{patientId}` | `patients/profile/httpProfileService.ts` | GET | `/api/v1/patients/{patientId}` | `Patient` | IMPLEMENTED API | Existing HTTP INTEGRATED |
| US-08 | Patient profile | `/patients/edit/{patientId}` | `patients/profile/httpProfileService.ts` | PUT | `/api/v1/patients/{patientId}` | `PatientUpdate` → `Patient` | IMPLEMENTED API | Existing HTTP INTEGRATED |
| US-09 / US-11 | Directory / book | `/doctors` / `/appointments` | `staff/httpDepartmentService.ts` | GET | `/api/v1/departments` | `Department[]` with `id` and `name` | IMPLEMENTED API | Existing HTTP INTEGRATED, reused for booking |
| US-09 / US-11 | Directory / book | `/doctors` / `/appointments` | `staff/httpStaffService.ts` | GET | `/api/v1/staff?department=…` | Optional department name → `Clinician[]` with `id`, `displayName` and `department` | IMPLEMENTED API | Existing HTTP INTEGRATED, reused for booking |
| US-11 / US-13 | Slots | `/appointments` | `appointments/httpAppointmentService.ts` | GET | `/api/v1/appointments/available-slots?clinicianId=…&date=…` | Clinician UUID, hospital date → `AppointmentSlot[]` | IMPLEMENTED API | HTTP INTEGRATED |
| US-11 | Book | `/appointments` | `appointments/httpAppointmentService.ts` | POST | `/api/v1/appointments` | `NewAppointment` → `Appointment` (201) | IMPLEMENTED API | HTTP INTEGRATED |
| US-12 / US-13 | Doctor/date schedule | `/appointments` | `appointments/httpAppointmentService.ts` | GET | `/api/v1/appointments?clinicianId=…&date=…` | Clinician UUID and date → `AppointmentScheduleItem[]` | IMPLEMENTED API | HTTP INTEGRATED |
| US-12 | Cancel | `/appointments` | `appointments/httpAppointmentService.ts` | POST | `/api/v1/appointments/{appointmentId}/cancel` | Appointment UUID, empty body → `Appointment` | IMPLEMENTED API | HTTP INTEGRATED |
| US-13 | Reschedule | `/appointments` | `appointments/httpAppointmentService.ts` | POST | `/api/v1/appointments/{appointmentId}/reschedule` | `AppointmentReschedule` → `Appointment` | IMPLEMENTED API | HTTP INTEGRATED |
| US-14 | Own daily schedule | `/schedule/today` | `appointments/httpAppointmentService.ts` | GET | `/api/v1/appointments` | No clinician filter for physician, server resolves own ID and current hospital date → `AppointmentScheduleItem[]` | IMPLEMENTED API | HTTP INTEGRATED |
| US-15 | Start examination | `/schedule/today` | `examinations/httpEncounterService.ts` | POST | `/api/v1/encounters` | `NewEncounter { appointmentId }` → `Encounter` (201) | PR #288 API | HTTP integrated |
| US-15 | Complete examination | `/schedule/today` | `examinations/httpEncounterService.ts` | PATCH | `/api/v1/encounters/{encounterId}` | `{ status: 'COMPLETED' }` → `Encounter` | PR #288 API | HTTP integrated |
| US-17.1 | Diagnosis catalog | `/schedule/today` | `clinicalRecords/httpClinicalRecordsService.ts` | GET | `/api/v1/icd10-codes` | Active `Icd10Code[]` | IMPLEMENTED API | HTTP integrated |
| US-17.1 | Clinical note | Schedule and patient profile history | `clinicalRecords/httpClinicalRecordsService.ts` | GET / PUT | `/api/v1/encounters/{encounterId}/clinical-note` | `ClinicalNoteUpdate` on PUT → `ClinicalNote` with `patientId` and `editable` | IMPLEMENTED API | HTTP integrated |
| US-17.2 | History and allergies | `/schedule/today` | `clinicalRecords/httpClinicalRecordsService.ts` | GET / PUT | `/api/v1/patients/{patientId}/medical-history` | `MedicalHistoryUpdate` with `version` on PUT → `MedicalHistory` | IMPLEMENTED API | HTTP INTEGRATED |
| US-17.3 | Medications | `/schedule/today` | `clinicalRecords/httpClinicalRecordsService.ts` | GET / POST | `/api/v1/patients/{patientId}/medications` | `Medication[]` on GET, `NewMedication` → `Medication` (201) on POST | IMPLEMENTED API | HTTP INTEGRATED |
| US-17.3 | Edit medication | `/schedule/today` | `clinicalRecords/httpClinicalRecordsService.ts` | PUT | `/api/v1/patients/{patientId}/medications/{medicationId}` | `MedicationUpdate` with `version` → `Medication` | IMPLEMENTED API | HTTP INTEGRATED |
| US-17.3 | Reports | `/schedule/today` | `clinicalRecords/httpClinicalRecordsService.ts` | GET / POST | `/api/v1/patients/{patientId}/reports` | `MedicalReport[]` on GET. JSON `NewMedicalReport` or multipart `report` JSON and `file` PDF → `MedicalReport` (201) | IMPLEMENTED API | HTTP INTEGRATED |
| US-17.3 | Report details | `/schedule/today` | `clinicalRecords/httpClinicalRecordsService.ts` | GET | `/api/v1/patients/{patientId}/reports/{reportId}` | `MedicalReport` with optional content or attachment metadata | IMPLEMENTED API | HTTP INTEGRATED |
| US-17.3 | Report PDF | `/schedule/today` | `clinicalRecords/httpClinicalRecordsService.ts` | GET | `/api/v1/patients/{patientId}/reports/{reportId}/file` | Authenticated `application/pdf` download | IMPLEMENTED API | HTTP INTEGRATED |
| US-18 | Previous examinations | Schedule and patient profile | `examinations/httpEncounterService.ts` | GET | `/api/v1/patients/{patientId}/examinations` | `ExaminationSummary[]` with encounter, appointment, patient and physician IDs and `hasClinicalNote` | PR #288 API | HTTP integrated |
| US-04 | Audit viewer | `/admin/audit-logs` | `admin/audit/model.ts` | Pending | Audit listing/filter operation | Actor/action/date/time, outcome/target and redaction policy | CONTRACT PENDING | MOCK ONLY |
| US-05 | Staff management | `/admin/staff` | `admin/staff/model.ts` | Pending | Staff account, reset, department, assignment and role matrix operations | Account, role, department, assignment and permission DTOs, protected-account conflicts | CONTRACT PENDING | MOCK ONLY (existing `GET /staff` is the clinician directory) |
| US-10 | Working hours | `/admin/working-hours` | `sprintWorkflows/model.ts` | Pending | Per-clinician schedule read/write | Weekday, start/end, zone, versions and how existing bookings are treated | CONTRACT PENDING | MOCK ONLY |
| US-16 | Patient check-in | `/appointments` and `/schedule/today` | `sprintWorkflows/model.ts` | Pending | Appointment check-in transition | Appointment ID, Waiting status, allowed appointment day and state transitions | CONTRACT PENDING | MOCK ONLY |
| US-19 | Test catalog | `/schedule/today` | `sprintWorkflows/model.ts` | Pending | Catalog listing | Code, display label, result type, unit, ranges and eligibility | CONTRACT PENDING | MOCK ONLY |
| US-19 | Request lab test | `/schedule/today` | `sprintWorkflows/model.ts` | POST | `/api/v1/lab-orders` | `NewLabOrder { encounterId, testCode }` → `LabOrder` (201) | PLANNED API | MOCK ONLY |
| US-20 | Pending requests | `/laboratory/worklist` | `sprintWorkflows/model.ts` | Pending | Authorized worklist discovery | Order, patient/test display, status, timestamps, units/ranges, pagination | CONTRACT PENDING | MOCK ONLY |
| US-20 | Enter lab result | `/laboratory/worklist` | `sprintWorkflows/model.ts` | POST | `/api/v1/lab-orders/{orderId}/results` | `NewLabResult` → `LabResult` (201) | PLANNED API | MOCK ONLY |
| US-21 | Discover encounter orders | `/schedule/today` | `sprintWorkflows/model.ts` | Pending | Encounter-scoped orders | Order ID, patient/encounter association and visibility | CONTRACT PENDING | MOCK ONLY |
| US-21 | Review lab result | `/schedule/today` | `sprintWorkflows/model.ts` | GET | `/api/v1/lab-orders/{orderId}/results` | `LabResult` with value, unit, optional human-readable reference range and note | PLANNED API | MOCK ONLY |
| US-22 | Ward occupancy | `/wards/occupancy` | `sprintWorkflows/model.ts` | Pending | Ward/bed listing and occupancy | Ward and bed identity, statuses, capacity, timestamps | CONTRACT PENDING | MOCK ONLY |

Appointments use offset-bearing timestamps from the slot response. Reception uses explicit doctor/day filters. The physician request omits the clinician ID, leaving ownership enforcement to the backend. The schedule supplies real patient IDs for medical history, medication and reports. Spring declares patient operations separately from encounter operations. The V8 encounter table and `JdbcEncounterDirectory` support note lookups by a known encounter UUID, but the schedule DTO has no encounter UUID and no lifecycle controller or encounter listing exposes one at this baseline. The frontend has no manual real-mode identifier input or synthetic encounter fallback.

## D. Backend integration guide

`createSprintServiceFactory` in `src/sprintWorkflows/service.ts` selects the HTTP adapters for a real authenticated session. Missing real-mode services are unavailable. Future adapters should implement the existing TypeScript interfaces, use the same authorized transport, and be wired in this factory. Keep the synthetic adapter usable under its explicit flags. Repeat contract and isolated end-to-end tests for each adapter.

| Capability and interface | Contract and permission decisions | Integration files and required verification |
| --- | --- | --- |
| Lifecycle / note discovery · `ExaminationService` and `ClinicalRecordsService` | Ship planned encounter start/complete under `ENCOUNTER_MANAGE` with assigned-physician ownership and confirm how an active or completed encounter UUID is recovered after reloading. Verify `CLINICAL_RECORD_VIEW` and `CLINICAL_NOTE_EDIT` plus locked/absent-note behavior | Add an examination HTTP adapter and bind returned encounter data in `PhysicianSchedulePage.tsx`. Keep the current clinical adapter. Test browse/reload, start, save, lock, wrong physician and wrong patient |
| Previous examinations · `ExaminationService.previous` | Confirm patient-scoped completed visit list, date/physician/diagnosis/encounter DTO, ordering/pagination and physician note visibility | Extend the examination HTTP adapter and factory. Test history sorting, empty response and role authorization |
| Check-in · `ExaminationService.checkIn` | Confirm Waiting representation, role and time eligibility, sequential state transitions and updated schedule DTO. V6/current OpenAPI status enums omit Waiting | Extend the appointment or examination adapter and runtime appointment parser. Test eligible/duplicate check-ins and observe Waiting in the assigned physician’s schedule |
| Working hours · `WorkingHoursService` | Confirm administrator authority, weekly DTO format, time zone, overlapping ranges, versioning and behavior when hours change around an existing booking. V6 provides seeded read-only working hours to appointment logic | Add working-hours HTTP adapter and connect it in factory. Test overlap, empty schedule, persistence and slot updates |
| Lab catalog, orders, worklist, and results · `LaboratoryService` | Confirm physician/lab-technician authorities, result data types, units, numeric ranges and flags, possible categorical outcomes, and encounter/patient ownership. Finish catalog, worklist and encounter-scoped listing contracts | Add laboratory HTTP adapter and factory wiring. Test request → worklist → result, rejected wrong roles/patients, concurrent result submissions and range flags |
| Audit · `AuditService` | Confirm administrator audit read authority, filter/pagination DTO, UTC boundaries and which details are redacted. Persistence and event export do not provide the audit listing HTTP API | Add `admin/audit/httpAuditService.ts` and select it in `admin/service.ts` when supported. Test user/action/date, paging and sensitive-field redaction |
| Staff administration · `StaffManagementService` | Confirm authorized account create/edit/deactivation/reset/role-matrix/department/assignment operations, validation paths and protected-account conflict codes. Server must enforce deactivation and session revocation | Add `admin/staff/httpStaffManagementService.ts` and select it in `admin/service.ts`. Adapt the page when DTOs are approved. Test last/current admin safeguards and deactivated-user login on a disposable backend |
| Ward occupancy · `WardService` | Confirm intended hospital roles and server authority, ward/bed DTO, occupied/available states and behavior for unavailable beds | Add ward HTTP adapter, then update route grants only when approved. Test each approved role, denial for other roles, zero capacity and cross-check totals |

Habib Yazar should confirm lifecycle/discovery, API DTOs and security mapping with the API owners. Yılmaz Şanlı should coordinate the remaining lifecycle, check-in and laboratory backend workstreams and the isolated test environment. Confirm ward permissions with the Product Owner before giving any additional role access. QA should use the parent acceptance criteria and document any tests run against the isolated environment.

## E. Running and testing locally

Use Node 22.18 or newer with npm. Run from `frontend` in PowerShell.

```powershell
npm.cmd ci
$env:VITE_AUTH_MOCK = 'true'
$env:VITE_SPRINT_WORKFLOWS_MOCK = 'true'
$env:VITE_ADMIN_AUDIT_MOCK = 'true'
$env:VITE_ADMIN_STAFF_MOCK = 'true'
$env:VITE_STAFF_MOCK = 'true'
$env:VITE_PATIENT_REGISTRATION_MOCK = 'true'
$env:VITE_PATIENT_SEARCH_MOCK = 'true'
$env:VITE_PATIENT_PROFILE_MOCK = 'true'
npm.cmd run dev -- --host 127.0.0.1
```

The new flag requires both Vite development mode and mock authentication. Existing admin demos keep their independent flags. The staff and three patient flags enable the existing Sprint 2 demos. Existing patient registration and profile mock edits can feed demo booking through the shared synthetic patient store. The separate admin staff demo does not change sign-in credentials or the scheduling demo’s fixed physician identities. Clinical data stays in memory. Sign out and switch roles in the **same tab** to preserve the linked workflows. Reload to restore the demo fixtures.

| Demo account | Test steps |
| --- | --- |
| `reception.demo` | Open Appointments. Select Cardiology and Dr. Demo Rowan, search for `Demo Avery`, then select the patient and an offered slot. Use a future date if no slots remain today. Cancel or reschedule a scheduled row and look for the previous time returned to availability. Check in the preseeded appointment for today and verify Waiting. |
| `doctor.demo` | Open Today’s schedule and verify only Dr. Demo Rowan’s appointments. Open the Waiting appointment, start the examination, check the allergy banner, save complaint/findings plus a free-text or ICD-10 diagnosis. Change a field, click another route and decline the leave prompt. Complete after saving and confirm the note becomes read-only. Expand Previous examinations and verify newest-first order. |
| `doctor.demo` | In the same record, edit history across the three categories and add a food or drug allergy. Open Medications, enter a valid start date, then edit an end date and verify the medication moves to Past when appropriate. Open Medical reports, create a text report or select the built-in synthetic PDF, then view and download the attachment. |
| `doctor.demo` then `lab.demo` then `doctor.demo` | Start an examination or leave it active, request a demo catalog test, and sign out. From the laboratory worklist, enter a value outside the displayed synthetic range and verify Completed. Sign back in as physician, open the same examination and verify the result and flag. |
| `admin.demo` | Filter Audit logs by user, action and 19 November 2026 (UTC). In Staff management, create a demo department, assign a doctor, and verify the signed-in administrator cannot be deactivated. In Doctor working hours, save non-overlapping ranges and verify the new availability with the receptionist. In Ward occupancy, compare per-bed statuses and totals. |
| `nurse.demo`, `care.demo`, `cleaning.demo` | Verify the added workflow links are absent. Enter a new protected hash path directly and verify a return to the signed-in role’s home. |

All these development accounts use the repository demo password `DemoOnly!321`. The UI theme toggle in the workspace header switches light and dark appearances. For keyboard testing, tab through native form controls and focus scrollable tables. The default backend proxy is `http://localhost:8080` for `/api`.

### Existing and new real HTTP integrations

Stop the dev server and set all `*_MOCK` flags to `false` or remove the PowerShell variables and any matching local env settings. Leave `VITE_DEPARTMENTS_PR251_COMPAT` off for the canonical DTO. Set `VITE_STAFF_HTTP_PREVIEW=true` and `VITE_DEPARTMENTS_HTTP_PREVIEW=true` if exercising the existing directory page in DEV. New appointment HTTP flows reuse the canonical staff and department adapters independently of directory preview flags. Build/preview modes exclude the mock modules. Only use an explicitly authorized disposable backend and synthetic records when validating real writes.

```powershell
npm.cmd test
npm.cmd run build
```

### Verification

The baseline production build passed. The baseline suite passed 123 of 128 tests. Five failures came from a stale `Not disclosed` fixture shared by existing patient integration tests. The fixture now uses the accepted `Female` value and asserts that a payload was produced. The existing validation and case assertions are preserved.

- `npm test` passed all 141 tests after the fixture correction, including 12 new Sprint workflow tests and one new administration test.
- `npm run build` passed TypeScript and Vite. The production artifact was checked with development flags set to verify mock data and implementation are excluded.
- The local Vite server returned the HTML entry point. Browser verification stopped at the user's request. Interactive role journeys, visual checks in both themes, and browser keyboard navigation were not completed.
- No live API requests or writes were tested against any database. New HTTP operations were exercised through stubbed responses and the existing authorized transport.

## F. Progress and verification matrix

| Scope | Frontend status | Implementation verification | Real E2E / remaining dependency |
| --- | --- | --- | --- |
| US-11, US-12, US-13, US-14, US-17.2, US-17.3 | Frontend completed for implemented HTTP workflows | HTTP adapter contracts tested successfully with stubbed responses. Connected mock flows tested | NOT TESTED against a running backend |
| US-17.1 | HTTP editor and explicit demo | Note retrieval, validation and read-only markup tests | Live verification pending. See retired-code limitation |
| US-15 | HTTP lifecycle and explicit demo | Request mapping, exact encounter recovery, conflicts and network failures tested | Live verification pending |
| US-18 | HTTP history for Physician and Administrator | Ordering, empty state and authorization tested | Live verification pending |
| US-04 | Existing frontend workflow reused | Audit filter and role tests passed | Blocked by missing audit list contract |
| US-05 | Frontend partially completed at user-story level | Staff and department management, permission simulation and protected accounts tested | Blocked by missing admin contracts. Sign-in enforcement and resets require backend |
| US-10, US-16 | Frontend completed in demo | Working hour/slot consistency and Waiting state transition tested successfully | Blocked by missing management and check-in contracts |
| US-19, US-20, US-21 | Frontend completed in demo | Request, worklist, result and encounter scoping tested successfully | Waiting for planned lab API and missing discovery contracts |
| US-22 | Frontend completed for administrator demo | Count derivation and role denial tested successfully | Blocked by missing occupancy contract and approved roles |
| US-01/02/06/07/08/09 | Existing HTTP integrations preserved | Existing unit, contract and authorization tests executed | Prior Sprint 2 evidence linked above. No new live backend tests |

## G. Local change inventory

The worktree started clean. The branch, HEAD and staged file listing matched the baseline after implementation. The SHA-256 digests of the seven existing CSS files and both npm manifest files matched byte for byte. The backend, database, deployment files, shared API contract, and existing HTTP adapters were verified against HEAD.

### Modified (14)

- `frontend/.env.example`
- `frontend/README.md`
- `frontend/src/App.tsx`
- `frontend/src/admin/staff/StaffManagementPage.tsx`
- `frontend/src/admin/staff/StaffSettings.tsx`
- `frontend/src/admin/staff/mockStaffManagementService.ts`
- `frontend/src/admin/staff/model.ts`
- `frontend/src/auth/permissions.ts`
- `frontend/src/auth/routing.ts`
- `frontend/src/main.tsx`
- `frontend/src/vite-env.d.ts`
- `frontend/tests/admin-demo.test.mjs`
- `frontend/tests/backend-integration.test.mjs`
- `frontend/tests/permissions.test.mjs`

### New (24)

- `frontend/SPRINT3_FINAL_README.md`
- `frontend/src/admin/hours/WorkingHoursPage.tsx`
- `frontend/src/appointments/AppointmentsPage.tsx`
- `frontend/src/appointments/httpAppointmentService.ts`
- `frontend/src/appointments/model.ts`
- `frontend/src/clinicalRecords/ClinicalNoteEditor.tsx`
- `frontend/src/clinicalRecords/MedicalHistoryPanel.tsx`
- `frontend/src/clinicalRecords/MedicationPanel.tsx`
- `frontend/src/clinicalRecords/ReportPanel.tsx`
- `frontend/src/clinicalRecords/httpClinicalRecordsService.ts`
- `frontend/src/clinicalRecords/model.ts`
- `frontend/src/clinicalRecords/validation.ts`
- `frontend/src/examinations/PhysicianSchedulePage.tsx`
- `frontend/src/laboratory/LaboratoryPages.tsx`
- `frontend/src/sprintWorkflows/http.ts`
- `frontend/src/sprintWorkflows/mockSprintServices.ts`
- `frontend/src/sprintWorkflows/mode.ts`
- `frontend/src/sprintWorkflows/model.ts`
- `frontend/src/sprintWorkflows/service.ts`
- `frontend/src/sprintWorkflows/sprint.css`
- `frontend/src/sprintWorkflows/syntheticReport.ts`
- `frontend/src/sprintWorkflows/ui.tsx`
- `frontend/src/wards/WardOccupancyPage.tsx`
- `frontend/tests/sprint-workflows.test.mjs`

No tracked files were deleted.

## Installed transitive frontend dependencies

Platform-specific packages that were not installed locally are listed only in [package-lock.json](package-lock.json).

| Package | Installed Windows version | Lockfile resolved version |
| --- | --- | --- |
| `@babel/code-frame` | `7.29.7` | `7.29.7` |
| `@babel/compat-data` | `7.29.7` | `7.29.7` |
| `@babel/core` | `7.29.13` | `7.29.13` |
| `@babel/generator` | `7.29.14` | `7.29.14` |
| `@babel/helper-compilation-targets` | `7.29.13` | `7.29.13` |
| `@babel/helper-globals` | `7.29.7` | `7.29.7` |
| `@babel/helper-module-imports` | `7.29.7` | `7.29.7` |
| `@babel/helper-module-transforms` | `7.29.14` | `7.29.14` |
| `@babel/helper-plugin-utils` | `7.29.7` | `7.29.7` |
| `@babel/helper-string-parser` | `7.29.14` | `7.29.14` |
| `@babel/helper-validator-identifier` | `7.29.7` | `7.29.7` |
| `@babel/helper-validator-option` | `7.29.7` | `7.29.7` |
| `@babel/helpers` | `7.29.14` | `7.29.14` |
| `@babel/parser` | `7.29.14` | `7.29.14` |
| `@babel/plugin-transform-react-jsx-self` | `7.29.7` | `7.29.7` |
| `@babel/plugin-transform-react-jsx-source` | `7.29.7` | `7.29.7` |
| `@babel/template` | `7.29.7` | `7.29.7` |
| `@babel/traverse` | `7.29.14` | `7.29.14` |
| `@babel/types` | `7.29.14` | `7.29.14` |
| `@date-fns/tz` | `1.5.0` | `1.5.0` |
| `@esbuild/win32-x64` | `0.28.2` | `0.28.2` |
| `@jridgewell/gen-mapping` | `0.3.13` | `0.3.13` |
| `@jridgewell/remapping` | `2.3.5` | `2.3.5` |
| `@jridgewell/resolve-uri` | `3.1.3` | `3.1.3` |
| `@jridgewell/sourcemap-codec` | `1.6.0` | `1.6.0` |
| `@jridgewell/trace-mapping` | `0.3.31` | `0.3.31` |
| `@rolldown/pluginutils` | `1.0.0-rc.3` | `1.0.0-rc.3` |
| `@rollup/rollup-win32-x64-gnu` | `4.68.7` | `4.68.7` |
| `@rollup/rollup-win32-x64-msvc` | `4.68.7` | `4.68.7` |
| `@types/babel__core` | `7.20.5` | `7.20.5` |
| `@types/babel__generator` | `7.27.0` | `7.27.0` |
| `@types/babel__template` | `7.4.4` | `7.4.4` |
| `@types/babel__traverse` | `7.28.0` | `7.28.0` |
| `@types/estree` | `1.0.10` | `1.0.10` |
| `baseline-browser-mapping` | `2.11.38` | `2.11.38` |
| `browserslist` | `4.29.6` | `4.29.6` |
| `caniuse-lite` | `1.0.30001826` | `1.0.30001826` |
| `convert-source-map` | `2.0.0` | `2.0.0` |
| `csstype` | `3.2.4` | `3.2.4` |
| `date-fns` | `4.4.0` | `4.4.0` |
| `debug` | `4.4.3` | `4.4.3` |
| `electron-to-chromium` | `1.5.491` | `1.5.491` |
| `esbuild` | `0.28.2` | `0.28.2` |
| `escalade` | `3.2.0` | `3.2.0` |
| `fdir` | `6.5.0` | `6.5.0` |
| `gensync` | `1.0.0-beta.2` | `1.0.0-beta.2` |
| `js-tokens` | `4.0.0` | `4.0.0` |
| `jsesc` | `3.1.0` | `3.1.0` |
| `json5` | `2.2.3` | `2.2.3` |
| `lru-cache` | `5.1.1` | `5.1.1` |
| `ms` | `2.1.3` | `2.1.3` |
| `nanoid` | `3.3.20` | `3.3.20` |
| `node-releases` | `2.0.65` | `2.0.65` |
| `picocolors` | `1.1.1` | `1.1.1` |
| `picomatch` | `4.0.7` | `4.0.7` |
| `postcss` | `8.5.33` | `8.5.33` |
| `react-refresh` | `0.18.0` | `0.18.0` |
| `rollup` | `4.68.7` | `4.68.7` |
| `scheduler` | `0.28.0` | `0.28.0` |
| `semver` | `6.3.2` | `6.3.2` |
| `source-map-js` | `1.2.3` | `1.2.3` |
| `tinyglobby` | `0.2.17` | `0.2.17` |
| `update-browserslist-db` | `1.4.0` | `1.4.0` |
| `yallist` | `3.1.1` | `3.1.1` |
