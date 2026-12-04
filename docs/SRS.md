# Software Requirements Specification (SRS) & Product Backlog

> **Status: Sprint 2 requirements baseline, revision 1.1 (2 December 2026; baseline v1.0 of 23 November 2026).** Implementation evidence and Product Owner acceptance are reported separately.

> Any changes to this document must be traceable. Entries must have a clear reason for existing / traceable link to the required functionality.

---

## 1. Document Control & Team Ownership

| Field | Value |
|---|---|
| Project | HMS Community — Hospital Management System |
| Course | BM321 / SENG321, Team 15 |
| Baseline | Sprint 2, version 1.0 |
| Baseline date | 23 November 2026 |
| Current revision | 1.1 — 2 December 2026: data requirements for US-01, US-06 and US-08 added (`#114`, `#177`, `#196`); US-03 issue status corrected; gender values recorded (Product Owner decision, `#254`) |
| Requirements owner | Hüseyin Tutak — Product Owner |
| Architecture owner | Habib Yazar — Technical Lead |
| QA owner | Yusuf Arda Şanlı |
| Repository | https://github.com/HabibYazar/SoftwareEngineering321 |
| API contract | [OpenAPI 3.1](../api/openapi.yaml) |
| Refined backlog | [Sprint 2 Refined Backlog](sprint-2/refined-backlog.md) |
| Quality specifications | [NFR and Quality Measures](sprint-2/quality-measures.md) |
| Verification | [Sprint 2 Integration Report](sprint-2/README.md) |

### 1.1 Purpose and scope

This SRS establishes the functional and quality requirements for the educational HMS Community prototype. Sprint 2 focuses on staff authentication, authorization, audit infrastructure, patient registration, search and update, and the clinician directory. Appointment scheduling, clinical examinations and laboratory workflows belong to later iterations.

All demonstration data must be synthetic. The application is not approved for clinical deployment.

### 1.2 Status interpretation

- **Implemented:** corresponding code exists in the integrated repository.
- **Verified:** a specified automated or local test has produced evidence.
- **Accepted:** the Product Owner has formally accepted the complete story.
- A merged PR or a passing build does not automatically mean that every acceptance criterion is verified or that the parent Issue should be closed.

The GitHub Issue states in this baseline were checked on 23 November 2026 and re-checked on 2 December 2026. Issue status and implementation evidence are deliberately tracked separately.

---

### 1.3 Stakeholders and operating context

- **Receptionists:** register, search and update patients; browse doctors.
- **Administrators:** access permitted administration functions.
- **Physicians and other staff:** authenticate and use functions allowed by the role-permission matrix.
- **Product Owner:** validates requirements and acceptance criteria.
- **QA team:** verifies requirements through reproducible tests.

### 1.4 External interfaces

- **Web interface:** React and TypeScript, served by Nginx.
- **REST API:** Spring Boot, JSON, `/api/v1` endpoints.
- **Authentication:** username/password login and Bearer session tokens.
- **Database:** PostgreSQL 17 with JDBC and Flyway migrations.
- **Future external systems:** laboratory devices and national healthcare integrations are outside the Sprint 2 implementation.

### 1.5 Assumptions and constraints

- Only synthetic demonstration records may be used.
- The prototype is not approved for clinical deployment.
- Protected operations require appropriate staff permissions.
- National ID uniqueness is enforced in the database.
- Architecture is a modular monolith with one backend deployment.
- Sprint 2 does not implement appointment booking, examinations or laboratory workflows.
- Quality targets must not be reported as achieved without measurement evidence.

### 1.6 Requirement traceability

Every Sprint 2 parent story is associated with its GitHub Issue, implementation files, verification tests and relevant integration evidence in the [requirements traceability matrix](sprint-2/traceability-matrix.md).

Database requirements are numbered `DR-xx.y` after the story they serve and trace to that story's data sub-issue (owner `@huseyin-tutak`). They are implemented by the Flyway migrations and verified by `db-tests/schema_tests.sql`.

## 2. Refined Product Backlog (Sprint 2)

The Sprint 2 baseline contains seven parent user stories totaling **35 Story Points**: 32 Must-priority points and 3 Should-priority points. Technical sub-issues do not add separate Story Points.

| Story | Parent Issue | Epic | Priority | SP | Issue status | Implementation evidence |
|---|---|---|---|---:|---|---|
| US-01 Staff Login | [#107](https://github.com/HabibYazar/SoftwareEngineering321/issues/107) | EP-08 | Must | 5 | Open | Login API and Docker authentication smoke test |
| US-02 Role-Based Access | [#130](https://github.com/HabibYazar/SoftwareEngineering321/issues/130) | EP-08 | Must | 8 | Open | Security filters and automated tests |
| US-03 Audit Logging | [#140](https://github.com/HabibYazar/SoftwareEngineering321/issues/140) | EP-08 | Must | 5 | Open | Database audit schema and functions; backend `#145` and QA `#148` still open |
| US-06 Register Patient | [#175](https://github.com/HabibYazar/SoftwareEngineering321/issues/175) | EP-01 | Must | 8 | Open | Patient API, frontend and validation tests |
| US-07 Search Patient | [#186](https://github.com/HabibYazar/SoftwareEngineering321/issues/186) | EP-01 | Must | 3 | Open | Search API and frontend tests |
| US-08 Update Patient | [#193](https://github.com/HabibYazar/SoftwareEngineering321/issues/193) | EP-01 | Should | 3 | Open | Update API, frontend and audit-related code |
| US-09 Doctor Directory | [#201](https://github.com/HabibYazar/SoftwareEngineering321/issues/201) | EP-03 | Must | 3 | Open | Directory API and Docker smoke test |

**Acceptance status:** An open parent Issue must not be represented as formally accepted solely because its implementation was merged. Full acceptance remains subject to the Product Owner and QA review.

Detailed prioritization, dependencies, acceptance checkpoints and traceability are recorded in [refined-backlog.md](sprint-2/refined-backlog.md).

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
- - **FR-02.6 (Physician Patient Access):** The frontend shall allow authorized Physicians to search patients and view existing patient profiles according to the approved `PATIENT_VIEW` permission.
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
- - **FR-07.6 (Authorized Patient Search):** The frontend shall allow authorized Administrator, Receptionist and Physician roles to search existing patient records.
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
- - **FR-08.7 (Patient Update Authorization):** The frontend shall restrict demographic patient updates to authorized users holding the applicable patient update permission.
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
