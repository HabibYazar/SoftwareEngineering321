# Software Requirements Specification (SRS) & Product Backlog

> **Status: Sprint 3 requirements, revision 1.2 (8 December 2026; Sprint 2 baseline v1.0 of 23 November 2026).** Implementation evidence and Product Owner acceptance are reported separately.

> Any changes to this document must be traceable. Entries must have a clear reason for existing / traceable link to the required functionality.

---

## 1. Document Control & Team Ownership

| Field | Value |
|---|---|
| Project | HMS Community — Hospital Management System |
| Course | BM321 / SENG321, Team 15 |
| Baseline | Sprint 2, version 1.0 |
| Baseline date | 23 November 2026 |
| Current revision | 1.2 — 8 December 2026: Sprint 3 refined backlog added (section 2.2); data requirements for US-11 to US-18 added (`#183`, `#102`, `#117`, `#124`, `#131`, `#139`; V13 in `#284`); Sprint 2 issue statuses updated; scope and constraints updated for Sprint 3; list formatting of FR-02.6, FR-07.6 and FR-08.7 corrected |
| Previous revision | 1.1 — 2 December 2026: data requirements for US-01, US-06 and US-08 added (`#114`, `#177`, `#196`); US-03 issue status corrected; gender values recorded (Product Owner decision, `#254`) |
| Requirements owner | Hüseyin Tutak — Product Owner |
| Architecture owner | Habib Yazar — Technical Lead |
| QA owner | Yusuf Arda Şanlı |
| Repository | https://github.com/HabibYazar/SoftwareEngineering321 |
| API contract | [OpenAPI 3.1](../api/openapi.yaml) |
| Refined backlog | [Sprint 2 Refined Backlog](sprint-2/refined-backlog.md); Sprint 3 in section 2.2 |
| Quality specifications | [NFR and Quality Measures](sprint-2/quality-measures.md) |
| Verification | [Sprint 2 Integration Report](sprint-2/README.md); Sprint 3 integration checks in `#234` |

### 1.1 Purpose and scope

This SRS establishes the functional and quality requirements for the educational HMS Community prototype. Sprint 2 covered staff authentication, authorization, audit infrastructure, patient registration, search and update, and the clinician directory. Sprint 3 (Week 8 MVP) adds appointment management, the physician daily schedule, the outpatient examination and core electronic medical records. Laboratory workflows belong to the Final iteration.

All demonstration data must be synthetic. The application is not approved for clinical deployment.

### 1.2 Status interpretation

- **Implemented:** corresponding code exists in the integrated repository.
- **Verified:** a specified automated or local test has produced evidence.
- **Accepted:** the Product Owner has formally accepted the complete story.
- A merged PR or a passing build does not automatically mean that every acceptance criterion is verified or that the parent Issue should be closed.

The GitHub Issue states in this document were checked on 23 November 2026 and re-checked on 2 and 8 December 2026. Issue status and implementation evidence are deliberately tracked separately.

---

### 1.3 Stakeholders and operating context

- **Receptionists:** register, search and update patients; browse doctors; book, cancel and reschedule appointments.
- **Administrators:** access permitted administration functions.
- **Physicians:** view their daily schedule, run examinations and keep the medical records of their patients.
- **Other staff:** authenticate and use functions allowed by the role-permission matrix.
- **Product Owner:** validates requirements and acceptance criteria.
- **QA team:** verifies requirements through reproducible tests.

### 1.4 External interfaces

- **Web interface:** React and TypeScript, served by Nginx.
- **REST API:** Spring Boot, JSON, `/api/v1` endpoints.
- **Authentication:** username/password login and Bearer session tokens.
- **Database:** PostgreSQL 17 with JDBC and Flyway migrations.
- **Future external systems:** laboratory devices and national healthcare integrations are outside the current implementation.

### 1.5 Assumptions and constraints

- Only synthetic demonstration records may be used.
- The prototype is not approved for clinical deployment.
- Protected operations require appropriate staff permissions.
- National ID uniqueness is enforced in the database.
- Architecture is a modular monolith with one backend deployment.
- Hospital local time is Europe/Istanbul: working hours, appointment slots and "today" in the physician schedule use it.
- Laboratory workflows (US-19 to US-21) belong to the Final iteration and are not part of Sprint 3.
- Quality targets must not be reported as achieved without measurement evidence.

### 1.6 Requirement traceability

Every Sprint 2 parent story is associated with its GitHub Issue, implementation files, verification tests and relevant integration evidence in the [requirements traceability matrix](sprint-2/traceability-matrix.md).

Database requirements are numbered `DR-xx.y` after the story they serve and trace to that story's data sub-issue (owner `@huseyin-tutak`); US-12, US-13 and US-15 have no data sub-issue, so their requirements trace to the migration that implements them. They are implemented by the Flyway migrations (Sprint 3: V6 to V13) and verified by `db-tests/schema_tests.sql`, `db-tests/clinical_note_rules_tests.sql` (US-17.1) and `db-tests/encounter_completion_tests.sql` (US-15).

## 2. Refined Product Backlog

### 2.1 Sprint 2

The Sprint 2 baseline contains seven parent user stories totaling **35 Story Points**: 32 Must-priority points and 3 Should-priority points. Technical sub-issues do not add separate Story Points.

| Story | Parent Issue | Epic | Priority | SP | Issue status | Implementation evidence |
|---|---|---|---|---:|---|---|
| US-01 Staff Login | [#107](https://github.com/HabibYazar/SoftwareEngineering321/issues/107) | EP-08 | Must | 5 | Closed — accepted 6 Dec 2026 | Login API and Docker authentication smoke test; QA `#125` |
| US-02 Role-Based Access | [#130](https://github.com/HabibYazar/SoftwareEngineering321/issues/130) | EP-08 | Must | 8 | Open | Security filters and automated tests; QA `#137` open |
| US-03 Audit Logging | [#140](https://github.com/HabibYazar/SoftwareEngineering321/issues/140) | EP-08 | Must | 5 | Open | Database audit schema and functions; backend `#145` and QA `#148` still open |
| US-06 Register Patient | [#175](https://github.com/HabibYazar/SoftwareEngineering321/issues/175) | EP-01 | Must | 8 | Closed — accepted 6 Dec 2026 | Patient API, frontend and validation tests; QA `#184` |
| US-07 Search Patient | [#186](https://github.com/HabibYazar/SoftwareEngineering321/issues/186) | EP-01 | Must | 3 | Closed — accepted 6 Dec 2026 | Search API and frontend tests; QA `#191` |
| US-08 Update Patient | [#193](https://github.com/HabibYazar/SoftwareEngineering321/issues/193) | EP-01 | Should | 3 | Open | Update API, frontend and audit-related code; QA `#203` done, audit evidence pending |
| US-09 Doctor Directory | [#201](https://github.com/HabibYazar/SoftwareEngineering321/issues/201) | EP-03 | Must | 3 | Open | Directory API and Docker smoke test; QA `#206` done, backend `#204` still open |

**Acceptance status:** An open parent Issue must not be represented as formally accepted solely because its implementation was merged. Full acceptance remains subject to the Product Owner and QA review.

Detailed prioritization, dependencies, acceptance checkpoints and traceability are recorded in [refined-backlog.md](sprint-2/refined-backlog.md).

### 2.2 Sprint 3 (Week 8 MVP)

The Sprint 3 scope contains nine parent user stories totaling **35 Story Points**: 24 Must-priority points and 11 Should-priority points, as planned in [Product Backlog V3](sprint-1/backlog.md). Technical sub-issues do not add separate Story Points. All Sprint 3 data sub-issues are closed.

| Story | Parent Issue | Epic | Priority | SP | Issue status | Implementation evidence |
|---|---|---|---|---:|---|---|
| US-11 Create Appointment | [#181](https://github.com/HabibYazar/SoftwareEngineering321/issues/181) | EP-02 | Must | 8 | Open | Booking with conflict-safe 15-minute slots works in the browser; QA `#190` open |
| US-12 Cancel Appointment | [#174](https://github.com/HabibYazar/SoftwareEngineering321/issues/174) | EP-02 | Must | 2 | Open | Cancellation releases the slot; QA `#180` open |
| US-13 Reschedule Appointment | [#97](https://github.com/HabibYazar/SoftwareEngineering321/issues/97) | EP-02 | Should | 3 | Open | Moving to a free slot works; QA `#100` open |
| US-14 Physician Daily Schedule | [#101](https://github.com/HabibYazar/SoftwareEngineering321/issues/101) | EP-02 | Must | 3 | Open | Own appointments in time order, cancelled rows marked; QA `#105` open |
| US-15 Start and Complete Examination | [#106](https://github.com/HabibYazar/SoftwareEngineering321/issues/106) | EP-04 | Must | 3 | Open | Database rules in V6, V8 and V13 (`#284`); backend `#108` (`POST /encounters`, `PATCH /encounters/{encounterId}`) implemented; QA `#110` open |
| US-17.1 Examination Note and Diagnosis | [#116](https://github.com/HabibYazar/SoftwareEngineering321/issues/116) | EP-05 | Must | 5 | Open | Note API (`#119`), editor and ICD-10 subset (V10, V11) in place; backend `#108` unblocked, frontend `#120` and QA `#121` open |
| US-17.2 Medical History and Allergies | [#123](https://github.com/HabibYazar/SoftwareEngineering321/issues/123) | EP-05 | Must | 3 | Open | History, allergies and allergy warning work in the browser; QA `#128` open |
| US-17.3 Medication History and Reports | [#129](https://github.com/HabibYazar/SoftwareEngineering321/issues/129) | EP-05 | Should | 5 | Open | Medications, text reports and PDF upload work in the browser; QA `#136` open |
| US-18 View Patient History | [#138](https://github.com/HabibYazar/SoftwareEngineering321/issues/138) | EP-05 | Should | 3 | Open | Data and indexes in V8; backend `#141` (`GET /patients/{patientId}/examinations`) implemented; QA `#143` open |

**Status on 11 December 2026:** The second integration check (`#234`, 7 December 2026) found no defects in US-11, US-12, US-13, US-14, US-17.2 and US-17.3. The backend APIs for US-15 (`#108`) and US-18 (`#141`) are now implemented on the feature branch with unit and PostgreSQL integration tests, unblocking frontend integration (`#109`, `#120`, `#142`) and QA verification. No Sprint 3 story has been accepted yet: acceptance follows QA verification of each story's acceptance criteria.

---

## 3. Functional Requirements

### 3.1 Epic EP-03: Doctor & Staff Management

#### US-09: List Doctors by Department (`#201`)
* **User Story:** As a receptionist, I want to view doctors filtered by department so that I can choose the right doctor for a patient.
* **Parent Acceptance Criteria:**
  1. All departments are listed from seeded database records.
  2. Selecting a specific department returns and displays only the doctors associated with that department.
  3. Only synthetic demonstration data is used (no real patient or personnel records).

##### Dependent Data Requirements (`#202` — Owner: `@huseyin-tutak`)
* **FR-09.1 (Department & Doctor Schema):** The relational database schema must enforce a foreign-key relationship (`department_id`) linking each doctor record to a valid department record.

##### Backend API Requirements (`#204` — Owner: `@Zmly007`)
* **FR-09.2 (List and Filter Clinicians Endpoint):** The backend REST API shall expose a `GET /api/v1/staff` endpoint supporting an optional `department` query parameter (`GET /api/v1/staff?department={name}`) that queries the database and returns a JSON array of matching clinician records with HTTP `200 OK`.
* **FR-09.3 (Empty Filter Result Handling):** When filtering by a department that has no assigned clinicians or does not exist, the backend shall return HTTP `200 OK` with an empty JSON array (`[]`) rather than failing or throwing an unhandled exception.

##### Frontend Requirements (`#205` — Owner: `@ardaservetusta-lang`)

- **FR-09.7 (Department Selection):** The frontend shall provide a keyboard-accessible department selector that presents available departments to an authorized Receptionist.
- **FR-09.8 (Doctor Filtering):** When a department is selected, the frontend shall display only clinicians associated with that department, including their display names and departments.
- **FR-09.9 (Results and Feedback):** The frontend shall display an appropriate loading indicator, a clear empty-results message when no clinicians match the selected department, and an error message when a request fails.
- **FR-09.10 (Access Control):** The frontend shall restrict the doctor directory to roles explicitly permitted by the approved role-permission matrix. Until additional permissions are approved, the verified Receptionist workflow shall be enabled and other roles denied.

**Verification Method:** Test department selection, filtered clinician results, empty responses, request failures, keyboard interaction and unauthorized navigation using synthetic demonstration data.

**Integration status:** The merged API returns departments from PostgreSQL independently of doctor records. The local Docker smoke test returned 10 departments and 7 cardiology doctors. Additional browser accessibility acceptance remains a separate QA activity.
---

### 3.2 Authentication, Audit and Patient Management

#### US-01: Staff Login (`#107` — Frontend `#122`)

**Owner:** `@ardaservetusta-lang`

**User Story:** As a staff member, I want to log in with my username and password so that I can access the system according to my role.

**Functional Requirements:**

- **FR-01.1 (Login Fields):** The frontend shall provide labeled username and password input fields and a sign-in action for staff members.
- **FR-01.2 (Successful Authentication):** After receiving a successful authentication response containing a valid session token and supported role, the frontend shall navigate the user to the appropriate role-specific home screen.
- **FR-01.3 (Invalid Credentials):** The frontend shall display an error message when authentication fails and shall not grant access to protected pages.
- **FR-01.4 (Logout):** The frontend shall provide a logout action that clears the active client session and prevents access to protected pages through browser history after logout.
- **FR-01.5 (Login Feedback):** The frontend shall display a loading state during authentication and prevent duplicate login submissions while a request is pending.

**Verification Method:** Test successful and unsuccessful login, session handling, logout, role-based redirection, network errors and protected navigation using synthetic staff accounts.

**Integration status:** `POST /api/v1/auth/login` and `POST /api/v1/auth/logout` are implemented. Seven role-based login cases (six demo accounts and one administrator) passed the local Docker smoke test. Logout revocation requires its own acceptance evidence.

##### Dependent Data Requirements (`#114` — Owner: `@huseyin-tutak`)
* **DR-01.1 (Role Catalogue):** The database shall store exactly the seven roles of US-02, with codes equal to the OpenAPI `LoginResponse.role` values.
* **DR-01.2 (Accounts):** Each staff member shall have at most one user account with a unique, case-insensitive username that only an administrator can change.
* **DR-01.3 (Password Storage):** Passwords shall be stored only as BCrypt or Argon2 hashes; any other value shall be rejected (`HV001`).
* **DR-01.4 (Sessions):** Sessions shall store only the SHA-256 hash of the token. Logout shall end the session so that the token is rejected immediately; an administrator shall be able to end any session.
* **DR-01.5 (Inactive Accounts):** No session shall be created for a deactivated account (`HS003`).

---

#### US-02: Role-Based Access Control (`#130` — Frontend `#135`)

**Owner:** `@ardaservetusta-lang`

**User Story:** As an administrator, I want each function to be restricted by role so that users can only perform authorized actions.

**Functional Requirements:**

- **FR-02.1 (Supported Roles):** The frontend shall recognize seven roles: Administrator, Receptionist, Physician, Nurse, Patient Care Assistant, Lab Technician and Cleaning Staff.
- **FR-02.2 (Permission Matrix):** The frontend shall determine access permissions using the Product Owner-approved role-permission matrix. Any unspecified permission shall be denied by default.
- **FR-02.3 (Menu Visibility):** The frontend shall hide navigation items and workflow actions that are not authorized for the signed-in user's role.
- **FR-02.4 (Protected Routes):** The frontend shall prevent unauthorized access through direct URLs, browser history navigation and page refresh.
- **FR-02.5 (Authorization Errors):** The frontend shall handle applicable HTTP 401 responses by invalidating the current client session and HTTP 403 responses by displaying an access-denied message without incorrectly logging the user out.
- **FR-02.6 (Physician Patient Access):** The frontend shall allow authorized Physicians to search patients and view existing patient profiles according to the approved `PATIENT_VIEW` permission.
- **FR-02.7 (Permission Separation):** The frontend shall distinguish patient viewing permissions from patient registration and updating permissions.
- **FR-02.8 (Physician Write Restrictions):** The frontend shall prevent Physicians from accessing patient registration and demographic editing workflows, including through direct navigation.
- **FR-02.9 (Existing Role Permissions):** The frontend shall preserve the approved patient registration and editing permissions of Administrator and Receptionist roles.

**Requirement Change Reference:** V12 permission migration, PR #278 and frontend PR #282.

**Verification Method:** Test all seven roles, menu visibility, direct URL access, refresh, browser navigation, session expiration and HTTP 401/403 responses.

**Integration status:** The backend enforces database-backed permissions using Spring Security. Role-aware frontend routing is implemented. Full seven-role negative authorization testing and Product Owner acceptance remain separate checkpoints.

---

#### US-03: Logging of All Actions ([#140](https://github.com/HabibYazar/SoftwareEngineering321/issues/140))

**Owner:** `@huseyin-tutak` (data requirements); QA: `@Ekejje`.

**User Story:** As a hospital administrator, I want system activity to be logged so that authorized personnel can investigate changes and maintain accountability.

**Functional Requirements:**

- **FR-03.1 Event Content:** An audit event shall record its actor, actor role, action, outcome, affected record type and identifier, session and timestamp. Updates shall record relevant before/after information; deletions shall record the reason.
- **FR-03.2 Coverage:** Patient, staff, account, department, permission and session changes shall generate audit records. Login, failed login, logout and session revocation shall also be auditable.
- **FR-03.3 Attribution:** Business-data changes requiring an acting user shall reject missing actor context.
- **FR-03.4 Immutability:** Ordinary application users shall not modify or delete audit events. Audit-read access shall be restricted to the approved permission.
- **FR-03.5 Privacy:** Passwords, password hashes, access tokens and secrets shall not appear in audit details.
- **FR-03.6 Archive Integrity:** Closed audit periods shall support verifiable archival and recovery with cryptographic integrity checks.

**Acceptance checkpoints:**

1. Required audit attributes are persisted.
2. Security events and supported data mutations are traceable.
3. Unauthorized audit modification is rejected.
4. Sensitive credentials are excluded from audit payloads.
5. Archive integrity can be verified.

**Verification:** Database migration V2, audit-related database tests and [data requirements](SRS-data-requirements.md). The complete acceptance checklist still requires QA/PO confirmation; closure of the technical issue alone is not evidence of end-to-end coverage.

---
#### US-06: Register Patient (`#175` — Frontend `#182`)

**Owner:** `@ardaservetusta-lang`

**User Story:** As a receptionist, I want to register a new patient so that their identity, contact and relative information are stored.

**Functional Requirements:**

- **FR-06.1 (Required Fields):** The frontend shall collect the patient's first name, last name, 11-digit synthetic national ID, date of birth, gender (Male or Female), phone number, address and condition level.
- **FR-06.2 (Condition Levels):** The frontend shall provide three selectable condition levels: Mild, Moderate and Advanced.
- **FR-06.3 (Advanced Condition):** When Advanced is selected, the frontend shall require the relative's full name, relationship degree and phone number before allowing submission.
- **FR-06.4 (Optional Relative Information):** When Mild or Moderate is selected, relative information shall be optional. Any provided relative information shall be validated.
- **FR-06.5 (Field Validation):** The frontend shall reject missing or invalid required values and display field-level validation errors.
- **FR-06.6 (Duplicate National ID):** When the registration service reports an existing national ID, the frontend shall display a duplicate-record error and shall not report successful registration.
- **FR-06.7 (Submission Feedback):** The frontend shall display loading, success and error states and prevent duplicate submissions while a registration request is pending.

**Verification Method:** Test all required fields, invalid data, 11-digit identity validation, condition levels, relative contact requirements, duplicate identity handling and submission feedback.

**Integration status:** `POST /api/v1/patients` is implemented with PostgreSQL-backed persistence and uniqueness constraints. The local Docker smoke test confirmed rejection of an invalid gender with HTTP 400; the complete valid-registration acceptance matrix requires separate verification.

##### Dependent Data Requirements (`#177` — Owner: `@huseyin-tutak`)
* **DR-06.1 (Required Fields):** First name, last name, national ID (11 digits, synthetic, unique), date of birth (1900-01-01 to today), gender, phone, address and condition level (`MILD` | `MODERATE` | `ADVANCED`) shall be mandatory.
* **DR-06.2 (Blank Detection):** A missing, empty or whitespace-only value shall be rejected before storage with `HV001`, reporting every failing field with its API name, column, data type and error kind.
* **DR-06.3 (Optional Relative):** Optional relative information shall be stored as a separate one-to-one record; no record means "not provided", so no placeholder value is stored.
* **DR-06.4 (Relative Rule):** For `ADVANCED` patients the relative's full name, relationship and phone shall be required, including when the level is raised later or the relative is removed.
* **DR-06.5 (Gender Values):** Product Owner decision (2 December 2026, `#254`): the prototype accepts only `Male` and `Female`. The database rule (migration V5), the OpenAPI enum and the registration form use the same two values.

---

#### US-07: Search Patient (`#186` — Frontend `#189`)

**Owner:** `@ardaservetusta-lang`

**User Story:** As a receptionist, I want to search patients by national ID or name so that I can quickly find an existing record.

**Functional Requirements:**

- **FR-07.1 (National ID Search):** The frontend shall allow an authorized Receptionist to search for a patient using an exact 11-digit synthetic national ID.
- **FR-07.2 (Partial Name Search):** The frontend shall support partial-name searches and display all matching patient records returned by the search service.
- **FR-07.3 (Empty Results):** When no matching patients are found, the frontend shall display a clear "No patient found" message.
- **FR-07.4 (Search Feedback):** The frontend shall display appropriate loading and error states and distinguish failed requests from successful searches with no results.
- **FR-07.5 (Patient Selection):** The frontend shall allow an authorized Receptionist to select a matching patient and navigate to that patient's profile.
- **FR-07.6 (Authorized Patient Search):** The frontend shall allow authorized Administrator, Receptionist and Physician roles to search existing patient records.
- **FR-07.7 (Role-Based Profile Navigation):** The frontend shall provide patient profile navigation according to the authenticated user's viewing and editing permissions.
- **FR-07.8 (Physician Read-Only Access):** The frontend shall direct Physicians to a read-only patient profile when selecting a patient search result.
- **FR-07.9 (Search Context Preservation):** The frontend shall preserve the relevant patient search context when returning from the read-only profile.

**Requirement Change Reference:** V12 permission migration and frontend PR #282.

**Verification Method:** Test exact national ID lookup, partial-name queries, multiple results, empty results, network failures and navigation to a selected patient's profile.

**Integration status:** Both `GET /api/v1/patients?nationalId=...` and `GET /api/v1/patients?name=...` are implemented. Automated tests exist; the local Docker smoke test did not independently exercise all search cases.

---

#### US-08: Update Patient Information (`#193` — Frontend `#200`)

**Owner:** `@ardaservetusta-lang`

**User Story:** As a receptionist, I want to update a patient's information so that their records stay current.

**Functional Requirements:**

- **FR-08.1 (Patient Profile):** The frontend shall allow an authorized Receptionist to select an existing patient from search results and open the corresponding patient profile.
- **FR-08.2 (Immutable National ID):** The frontend shall display the patient's national ID as read-only information and shall not permit modification of that value.
- **FR-08.3 (Editable Information):** The frontend shall allow editing of permitted patient details and apply the same validation rules used by US-06.
- **FR-08.4 (Advanced Condition Validation):** When the patient's condition level is Advanced, including when changed from Mild or Moderate, the frontend shall require valid relative contact information before allowing an update.
- **FR-08.5 (Update Feedback):** The frontend shall display saving, success and error states, prevent duplicate update submissions and warn users before discarding unsaved changes.
- **FR-08.6 (Updated Patient Information):** After a successful update, the frontend shall display the updated patient information in subsequent authorized patient searches and profile views.
- **FR-08.7 (Patient Update Authorization):** The frontend shall restrict demographic patient updates to authorized users holding the applicable patient update permission.
- **FR-08.8 (Read-Only Patient Profile):** The frontend shall allow authorized Physicians to view existing patient information without exposing editing or saving controls.
- **FR-08.9 (Unauthorized Update Protection):** The frontend shall prevent unauthorized patient update submissions before initiating HTTP update requests or modifying development mock data.
- **FR-08.10 (Clinical Permission Preservation):** The frontend shall preserve separately authorized physician clinical record operations when restricting demographic patient editing.

**Requirement Change Reference:** V12 permission migration and frontend PR #282.

**Verification Method:** Test patient selection, read-only national ID, editable fields, shared validation rules, Advanced relative contact requirements, synthetic patient updates, updated search results, unsaved changes warnings and access restrictions.

**Integration status:** `GET /api/v1/patients/{patientId}` and `PUT /api/v1/patients/{patientId}` are implemented. The frontend also supports opt-in development mock mode. Real API integration and complete update acceptance require browser/database verification.

**Audit dependency:** US-08 requires before/after audit records for successful updates. Audit infrastructure is present in PostgreSQL, but the complete acceptance criterion must be confirmed with a targeted update-and-audit integration test.

##### Dependent Data Requirements (`#196` — Owner: `@huseyin-tutak`)
* **DR-08.1 (Editable Fields):** All patient fields except the national ID shall be updatable by Receptionist and Administrator; a national ID change by any other role shall be rejected (`HV001`, `IMMUTABLE`). An administrator may correct the national ID.
* **DR-08.2 (Same Validation):** DR-06.1 to DR-06.5 shall also apply to updates.
* **DR-08.3 (Permission):** Only roles holding `PATIENT_UPDATE` (Administrator and Receptionist) may update a patient; other roles shall be rejected (`HA403`).
* **DR-08.4 (Audit):** Each update shall be logged with before and after values (see US-03).

### 3.3 Epic EP-02: Appointment Management — Sprint 3

#### US-11: Create Appointment (`#181`)

##### Frontend Requirements (`#188` — Owner: `@ardaservetusta-lang`)

- **FR-11.1 (Patient Selection):** The frontend shall allow an authorized Receptionist to search for and select an existing registered patient.
- **FR-11.2 (Physician Selection):** The frontend shall allow the Receptionist to select a department and display the corresponding physicians.
- **FR-11.3 (Date and Time Validation):** The frontend shall prevent the selection of past appointment dates and times.
- **FR-11.4 (Available Time Slots):** The frontend shall display only available 15-minute slots within the selected physician's working hours, as provided by the backend.
- **FR-11.5 (Appointment Creation):** The frontend shall allow the Receptionist to submit the selected patient, physician and appointment time using the approved API contract.
- **FR-11.6 (Booking Conflict):** The frontend shall display an appropriate error message when the selected appointment slot is no longer available.
- **FR-11.7 (Submission Feedback):** The frontend shall display loading, success and error states and prevent duplicate submissions while a booking request is pending.
- **FR-11.8 (Availability Refresh):** The frontend shall refresh appointment and availability information after a successful booking.

**Verification Method:** Test registered patient selection, department-based physician filtering, available slots, past dates, booking conflicts, successful submissions and API error handling.

##### Dependent Data Requirements (`#183` — Owner: `@huseyin-tutak`)
* **DR-11.1 (Slot Model):** An appointment shall reference one registered patient and one physician, last exactly 15 minutes and start on a quarter hour (:00, :15, :30 or :45).
* **DR-11.2 (No Double Booking):** A physician shall not have two non-cancelled appointments with the same start time. Booking or moving an appointment into a taken slot shall be rejected (409 `SLOT_UNAVAILABLE`), also when two requests arrive at the same time.
* **DR-11.3 (Bookable Physician):** Only a physician assigned to an active department whose account is not deactivated can be booked (`HB002`).
* **DR-11.4 (Future Time):** An appointment shall start in the future (`HB003`).
* **DR-11.5 (Working Hours):** The whole slot shall fall within one of the physician's working-hour periods for that weekday in hospital time (`HB004`). Working hours are stored per ISO weekday in quarter-hour steps; in Sprint 3 they come from seed data, and managing them is US-10 (Final).
* **DR-11.6 (Creation):** A new appointment shall have the status `SCHEDULED`. Only roles holding `APPOINTMENT_CREATE` (Receptionist and Administrator) may create one (`HA403`). Creation shall be audited (US-03).

#### US-12: Cancel Appointment (`#174`)

##### Frontend Requirements (`#178` — Owner: `@ardaservetusta-lang`)

- **FR-12.1 (Appointment Selection):** The frontend shall allow an authorized Receptionist to select an existing appointment for cancellation.
- **FR-12.2 (Cancellation Eligibility):** The frontend shall display cancellation actions only for appointments eligible for cancellation.
- **FR-12.3 (Cancellation Confirmation):** The frontend shall request confirmation before submitting a cancellation request.
- **FR-12.4 (Completed Appointment Protection):** The frontend shall prevent the cancellation of completed appointments.
- **FR-12.5 (Status Update):** The frontend shall display the updated appointment status after a successful cancellation.
- **FR-12.6 (Released Slot):** The frontend shall refresh available time slots after cancellation so that the released slot can be offered again when confirmed by the backend.
- **FR-12.7 (Error Handling):** The frontend shall display appropriate error messages for failed, repeated or unauthorized cancellation requests without reporting false success.

**Verification Method:** Test successful cancellation, confirmation, released slot availability, repeated cancellation, completed appointment restrictions and API errors.

##### Dependent Data Requirements (migration V6 — Owner: `@huseyin-tutak`)
* **DR-12.1 (Allowed Transition):** Only a `SCHEDULED` appointment may be cancelled; cancelling an appointment in any other status, including one that is already cancelled, shall be rejected (409 `APPOINTMENT_STATE_CONFLICT`, `HB001`). Only roles holding `APPOINTMENT_CANCEL` (Receptionist and Administrator) may cancel (`HA403`).
* **DR-12.2 (Released Slot):** A cancelled appointment shall remain stored with the status `CANCELLED` and shall no longer occupy its slot, so the slot can be booked again.
* **DR-12.3 (No Deletion):** The application shall not delete appointments. An appointment is removed only together with its patient, by an administrator, with a recorded reason (US-03).
* **DR-12.4 (Audit):** A cancellation shall be logged as its own action (`RECORD_CANCEL`) with the previous and new status.

#### US-13: Reschedule Appointment (`#97`)

##### Frontend Requirements (`#99` — Owner: `@ardaservetusta-lang`)

- **FR-13.1 (Appointment Selection):** The frontend shall allow an authorized Receptionist to select an appointment eligible for rescheduling.
- **FR-13.2 (Current Appointment Information):** The frontend shall display the existing patient, physician and appointment time before rescheduling.
- **FR-13.3 (Available Time Slots):** The frontend shall display available 15-minute slots according to the availability, working-hour and overlap rules defined in US-11.
- **FR-13.4 (Appointment Identity):** The frontend shall preserve the existing patient and physician association when rescheduling an appointment.
- **FR-13.5 (Invalid Rescheduling):** The frontend shall prevent rescheduling of appointments whose current status does not permit this operation.
- **FR-13.6 (Appointment Update):** The frontend shall display the updated appointment time after successful rescheduling.
- **FR-13.7 (Failure Handling):** The frontend shall display an appropriate error message if rescheduling fails and shall not present the requested time as confirmed.

**Verification Method:** Test successful rescheduling, unavailable slots, past appointment times, conflicting requests, appointment identity preservation and failed-request handling.

##### Dependent Data Requirements (migration V6 — Owner: `@huseyin-tutak`)
* **DR-13.1 (Eligible Status):** Only a `SCHEDULED` appointment may be moved (409 `APPOINTMENT_STATE_CONFLICT`, `HB001`). Only roles holding `APPOINTMENT_RESCHEDULE` (Receptionist and Administrator) may move it (`HA403`).
* **DR-13.2 (Same Patient and Physician):** Rescheduling shall change only the time. The patient and physician of an appointment cannot change, and the status and time cannot change in the same operation (`HB001`).
* **DR-13.3 (Same Slot Rules):** The new time shall meet DR-11.1 to DR-11.5.
* **DR-13.4 (Audit):** A change of time shall be logged with the old and new values (US-03).

#### US-14: Physician Daily Schedule (`#101`)

##### Frontend Requirements (`#104` — Owner: `@ardaservetusta-lang`)

- **FR-14.1 (Schedule Access):** The frontend shall provide access to the daily appointment schedule for the authorized Physician role.
- **FR-14.2 (Physician Appointment Scope):** The frontend shall display only the authenticated physician's appointments for the current day.
- **FR-14.3 (Chronological Ordering):** The frontend shall display appointments in ascending chronological order.
- **FR-14.4 (Appointment Information):** The frontend shall display the patient name, appointment time and current status for each appointment.
- **FR-14.5 (Cancelled Appointment Visibility):** The frontend shall keep cancelled appointments visible in their chronological positions within the daily schedule.
- **FR-14.6 (Cancelled Appointment Presentation):** The frontend shall visually distinguish cancelled appointments using a muted appearance and a readable Cancelled label.
- **FR-14.7 (Cancelled Appointment Restrictions):** The frontend shall prevent examination start and completion actions for cancelled appointments.
- **FR-14.8 (Schedule Feedback):** The frontend shall display appropriate loading, empty and error states.
- **FR-14.9 (Theme Compatibility):** The frontend shall maintain readable appointment information in both light and dark themes without relying exclusively on color to communicate appointment status.

**Verification Method:** Test physician-specific appointments, chronological ordering, appointment information, cancelled appointment visibility, unauthorized access, empty schedules and light/dark theme compatibility.

**Requirement Change Reference:** Product Owner feedback in issue #234 and frontend PR #282.

##### Dependent Data Requirements (`#102` — Owner: `@huseyin-tutak`)
* **DR-14.1 (Physician Identity):** Each physician's login account shall be linked to their staff record. The database shall identify the physician from the signed-in account, not from a value supplied by the client.
* **DR-14.2 (Own Schedule):** A physician (`APPOINTMENT_VIEW_OWN`) shall see only their own appointments. Viewing any physician's appointments requires `APPOINTMENT_VIEW` (Receptionist and Administrator).
* **DR-14.3 (Day and Status):** The schedule day shall be the calendar day in hospital time. Cancelled appointments shall remain in the schedule with the status `CANCELLED`.

### 3.4 Epic EP-04: Outpatient Management — Sprint 3

#### US-15: Start and Complete Examination (`#106`)

##### Frontend Requirements (`#109` — Owner: `@ardaservetusta-lang`)

- **FR-15.1 (Examination Access):** The frontend shall provide examination lifecycle actions through the authorized physician's appointment workflow.
- **FR-15.2 (Physician Ownership):** The frontend shall allow examination initiation only for appointments assigned to the authenticated physician.
- **FR-15.3 (Start Examination):** The frontend shall provide an action to start an eligible examination.
- **FR-15.4 (Complete Examination):** The frontend shall provide an action to complete an examination that is currently in progress.
- **FR-15.5 (Status Transition):** The frontend shall display examination status according to the approved lifecycle: Scheduled → In Examination → Completed.
- **FR-15.6 (Cancelled Appointment Protection):** The frontend shall prevent examination initiation for cancelled appointments.
- **FR-15.7 (Invalid Transition Protection):** The frontend shall prevent unsupported lifecycle actions and display appropriate error messages when a transition is rejected.
- **FR-15.8 (Status Synchronization):** The frontend shall update the displayed status after a successful examination lifecycle operation.

**Verification Method:** Test examination initiation, completion, status transitions, assigned physician restrictions, cancelled appointments and invalid transition handling.

##### Dependent Data Requirements (migrations V6, V8 and V13 `#284` — Owner: `@huseyin-tutak`)
* **DR-15.1 (Lifecycle):** An appointment shall move only from `SCHEDULED` to `IN_EXAMINATION` to `COMPLETED`; any other status change shall be rejected (`HB001`). Only the appointment's own physician, holding `ENCOUNTER_MANAGE`, may make these changes (`HC002`, `HA403`).
* **DR-15.2 (Start):** Starting an examination shall set the appointment to `IN_EXAMINATION` and create its examination record (encounter) in the same transaction. Each appointment shall have at most one encounter, with the same patient and physician. An encounter cannot be opened for a cancelled or completed appointment (`HB005`).
* **DR-15.3 (Completion):** Completing an examination shall set the appointment and its encounter to `COMPLETED` in the same transaction and record the completion time. When the transaction commits, an appointment shall be `COMPLETED` if and only if its encounter is `COMPLETED`; otherwise the whole transaction is rejected (`HB005`, 409 `ENCOUNTER_STATE_CONFLICT`). Product Owner decision: Option A in `#108`.
* **DR-15.4 (Final State):** A completed encounter cannot change (`HB005`). Starting and completing shall be audited (US-03).

### 3.5 Epic EP-05: Electronic Medical Records (EMR) — Sprint 3

#### US-17.1: Examination Note and Diagnosis (`#116`)

##### Frontend Requirements (`#120` — Owner: `@ardaservetusta-lang`)

- **FR-17.1.1 (Examination Context):** The frontend shall associate the clinical note workflow with the selected patient and examination.
- **FR-17.1.2 (Clinical Note Fields):** The frontend shall provide fields for recording the patient's complaint, examination findings and diagnosis.
- **FR-17.1.3 (ICD-10 Diagnosis):** The frontend shall allow authorized Physicians to select a diagnosis from the approved ICD-10 subset.
- **FR-17.1.4 (Free-Text Diagnosis):** The frontend shall allow diagnosis information to be entered as free text according to the approved API contract.
- **FR-17.1.5 (Input Validation):** The frontend shall validate required clinical note information before submission.
- **FR-17.1.6 (Note Editing):** The frontend shall allow authorized editing of clinical notes until the associated examination is completed.
- **FR-17.1.7 (Read-Only Notes):** The frontend shall display clinical notes associated with completed examinations in read-only mode.
- **FR-17.1.8 (Submission Feedback):** The frontend shall display loading, saving, success and error states for clinical note operations.
- **FR-17.1.9 (Unsaved Changes):** The frontend shall warn the user before discarding unsaved clinical note changes.

**Verification Method:** Test required clinical fields, ICD-10 selection, free-text diagnosis, patient and examination association, note editing, completed examination restrictions and failed submissions.

##### Dependent Data Requirements (`#117` — Owner: `@huseyin-tutak`)
* **DR-17.1.1 (Note Link):** Each examination shall have at most one note, linked to that examination and to the same patient. A note cannot move to another examination or patient (`HC001`).
* **DR-17.1.2 (Content):** Complaint (up to 2,000 characters), findings (up to 4,000) and diagnosis (up to 1,000) shall be required and not blank (`HV001`).
* **DR-17.1.3 (ICD-10 Subset):** The optional ICD-10 code shall come from the approved subset of 76 codes (V10). A new or changed code shall be active (`HV001`, `NOT_ALLOWED`). A code is retired by deactivating it, never by deleting it, so earlier notes keep their code.
* **DR-17.1.4 (Diagnosis Text):** The diagnosis text shall always be stored. When the physician selects only a code, the code's title is stored as the diagnosis text.
* **DR-17.1.5 (Editing Window):** Only the examination's physician, holding `CLINICAL_NOTE_EDIT`, may write the note (`HC002`), and only while the appointment and the encounter are `IN_EXAMINATION`. After completion the note is read-only (`HC001`).
* **DR-17.1.6 (Audit Privacy):** Changes to clinical records shall be audited with the changed field names and the patient identifier only; clinical text shall not be copied into the audit log. This applies to US-17.1, US-17.2 and US-17.3.

#### US-17.2: Medical History and Allergies (`#123`)

##### Frontend Requirements (`#127` — Owner: `@ardaservetusta-lang`)

- **FR-17.2.1 (Medical History Display):** The frontend shall display the selected patient's medical history to an authorized Physician.
- **FR-17.2.2 (Chronic Conditions):** The frontend shall allow authorized recording and viewing of chronic medical conditions.
- **FR-17.2.3 (Previous Illnesses and Surgeries):** The frontend shall allow authorized recording and viewing of previous illnesses and surgical history.
- **FR-17.2.4 (Allergy Information):** The frontend shall allow authorized recording of drug, food and other allergies.
- **FR-17.2.5 (Allergy Warning):** The frontend shall display recorded allergies as prominent warnings within the examination workflow.
- **FR-17.2.6 (Unknown Allergy Status):** The frontend shall distinguish unknown allergy information from a confirmed absence of known allergies.
- **FR-17.2.7 (Input Validation):** The frontend shall validate required medical history and allergy information before submission.
- **FR-17.2.8 (Concurrent Update Handling):** The frontend shall display an appropriate conflict message when an update is rejected because the underlying medical record has changed.
- **FR-17.2.9 (Access Restrictions):** The frontend shall restrict medical history and allergy operations according to the approved role-permission matrix.

**Verification Method:** Test medical history recording, chronic conditions, previous illnesses, surgeries, allergy categories, allergy warnings, unknown allergy status, concurrent updates and unauthorized access.

##### Dependent Data Requirements (`#124` — Owner: `@huseyin-tutak`)
* **DR-17.2.1 (Recorded or Unknown):** Each patient shall have at most one medical record. No record means that the history and allergies were never recorded (unknown); a record without allergies means that no allergies are known.
* **DR-17.2.2 (History Entries):** A history entry shall have a category (`CHRONIC_CONDITION` | `PAST_ILLNESS` | `SURGERY`) and a description of up to 500 characters. The same active entry cannot be recorded twice for a patient (case-insensitive).
* **DR-17.2.3 (Allergies):** An allergy shall have a type (`DRUG` | `FOOD` | `OTHER`), a substance of up to 200 characters and optional notes of up to 1,000 characters. The same active allergy (type and substance, case-insensitive) cannot be recorded twice.
* **DR-17.2.4 (Removal):** A removed entry or allergy shall be marked as removed, not deleted, and cannot be changed afterwards (`HC001`). An entry cannot move to another patient.
* **DR-17.2.5 (Concurrent Updates):** The medical record shall carry a version number. An update based on an older version shall be rejected without writing anything.
* **DR-17.2.6 (Permissions):** Reading requires `CLINICAL_RECORD_VIEW` and writing requires `CLINICAL_RECORD_EDIT`; both are held by Physician and Administrator. Other roles shall be rejected (`HA403`).

#### US-17.3: Medication History and Reports (`#129`)

##### Frontend Requirements (`#134` — Owner: `@ardaservetusta-lang`)

- **FR-17.3.1 (Medication History):** The frontend shall display the selected patient's current and past medications.
- **FR-17.3.2 (Medication Recording):** The frontend shall allow authorized Physicians to record medication information.
- **FR-17.3.3 (Medication Dates):** The frontend shall provide fields for medication start and end dates according to the approved data model.
- **FR-17.3.4 (Date Validation):** The frontend shall prevent submission of medication records whose end date precedes the start date.
- **FR-17.3.5 (Medical Report Creation):** The frontend shall allow authorized Physicians to create medical reports using the supported report categories.
- **FR-17.3.6 (PDF Attachment):** The frontend shall allow authorized Physicians to attach medical reports in PDF format according to the approved API contract.
- **FR-17.3.7 (Report Ordering):** The frontend shall display medical reports in chronological order as defined by the approved API contract.
- **FR-17.3.8 (Report Access):** The frontend shall allow authorized users to view saved medical reports and access available PDF attachments.
- **FR-17.3.9 (Submission Feedback):** The frontend shall display appropriate loading, success, validation and error states.
- **FR-17.3.10 (Access Control):** The frontend shall restrict medication and medical report operations according to the approved role-permission matrix.

**Verification Method:** Test current and past medications, medication dates, invalid date ranges, report creation, valid and invalid PDF attachments, report ordering, report access and unauthorized operations.

##### Dependent Data Requirements (`#131` — Owner: `@huseyin-tutak`)
* **DR-17.3.1 (Medications):** A medication shall have a name (up to 200 characters) and a start date (1900-01-01 or later), and may have a dosage, an end date and notes. An end date before the start date shall be rejected.
* **DR-17.3.2 (Current and Past):** A medication is current when it has no end date or its end date is today or later; otherwise it is past.
* **DR-17.3.3 (Reports):** A report shall have a type (`SICK_LEAVE` | `HEALTH` | `OTHER`), a title of up to 200 characters, a report date, and a text of up to 10,000 characters, a PDF attachment or both. Its author shall be the signed-in staff member (`HC002`).
* **DR-17.3.4 (PDF Attachments):** An attachment shall be a PDF file (content starting with `%PDF-`) of at most 5 MiB, with a file name of up to 150 characters. Its size and SHA-256 checksum are stored with the report and shall match the file. Report lists shall not load file content.
* **DR-17.3.5 (Immutability):** Reports and their attachments cannot be changed after saving (`HC001`). A medication cannot move to another patient (`HC001`), and a medication update based on an older version shall be rejected.
* **DR-17.3.6 (Permissions):** As DR-17.2.6.

#### US-18: View Patient History (`#138`)

##### Frontend Requirements (`#142` — Owner: `@ardaservetusta-lang`)

- **FR-18.1 (Previous Examinations):** The frontend shall display previous examinations associated with the selected patient.
- **FR-18.2 (Reverse Chronological Ordering):** The frontend shall display previous examinations from newest to oldest.
- **FR-18.3 (Examination Information):** The frontend shall display the examination date, physician and diagnosis for each historical examination.
- **FR-18.4 (Clinical Note Access):** The frontend shall allow authorized users to view the clinical note associated with a previous examination.
- **FR-18.5 (Authorized Roles):** The frontend shall restrict clinical note access to authorized Physician and Administrator roles.
- **FR-18.6 (Unauthorized Access Protection):** The frontend shall not expose clinical note information or related navigation actions to unauthorized roles.
- **FR-18.7 (Read-Only Historical Notes):** The frontend shall display completed examination notes in read-only mode.
- **FR-18.8 (History Feedback):** The frontend shall display appropriate loading, empty-history and error states.
- **FR-18.9 (Patient Context):** The frontend shall preserve the selected patient context while displaying previous examinations and clinical note details.

**Verification Method:** Test patient-specific examination history, reverse chronological ordering, examination information, Physician and Administrator permissions, unauthorized access and read-only clinical notes.

##### Dependent Data Requirements (`#139` — Owner: `@huseyin-tutak`)
* **DR-18.1 (History Data):** A patient's examinations shall be retrievable with their date, physician and diagnosis (text and ICD-10 code), newest first, through a per-patient index on the examination date.
* **DR-18.2 (Access):** Only roles holding `CLINICAL_RECORD_VIEW` may read previous examinations and their notes: Physician and Administrator (Product Owner decision of 1 December 2026, V12). Other roles shall be rejected (`HA403`).
* **DR-18.3 (Read-Only Notes):** Notes of completed examinations cannot be changed (DR-17.1.5).


## 4. Non-Functional Requirements (NFRs) & Quality Measures

The authoritative Sprint 2 quality specification is maintained in [quality-measures.md](sprint-2/quality-measures.md). Each requirement identifies a measurable target, test environment, verification method, evidence and current verification status.

| ID | Quality attribute | Measurable objective | Current verification |
|---|---|---|---|
| NFR-01 | Performance efficiency | Department/doctor reads: p95 <= 200 ms, p99 <= 500 ms under specified load | Load test pending |
| NFR-02 | Operability | Pre-cached local Docker stack operational within 60 seconds | Controlled timing test pending |
| NFR-03 | Reliability and integrity | Flyway-controlled schema, no unintended data loss on restart | Migrations verified; persistence restart test pending |
| NFR-04 | Security and privacy | Isolated database, non-root runtime, synthetic data only | Partial; frontend runtime privilege check required |
| NFR-05 | Maintainability | Required CI gates pass; target >= 50% unit line/branch coverage | CI passed; coverage threshold not enforced |
| NFR-06 | Audit integrity and efficiency | Immutable, verifiable, compact audit storage | Data workstream measurements documented; independent verification pending |

**Evidence distinction:** Targets are specifications, not automatically achieved results. The Docker smoke test verifies start-up, schema, authentication, clinician directory and a negative gender-validation case. It is not a replacement for load tests, accessibility tests, volume-restart tests or the complete PostgreSQL integration suite.

See [Sprint 2 verification report](sprint-2/README.md).
