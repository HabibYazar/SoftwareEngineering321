# Software Requirements Specification (SRS) & Product Backlog

> **Status: Final iteration requirements, revision 1.15 (26 December 2026; Sprint 2 baseline v1.0 of 23 November 2026; all revisions are listed in section 1).** Implementation evidence and Product Owner acceptance are reported separately.

> Any changes to this document must be traceable. Entries must have a clear reason for existing / traceable link to the required functionality.

---

## 1. Document Control & Team Ownership

| Field | Value |
|---|---|
| Project | HMS Community — Hospital Management System |
| Course | BM321 / SENG321, Team 15 |
| Baseline | Sprint 2, version 1.0 |
| Baseline date | 23 November 2026 |
| Current revision | 1.15 — 26 December 2026: statuses updated after the merges of `#366`, `#367`, `#369`, `#370`, `#373`, `#375` and `#376`: the laboratory, check-in, No-Show, the maintenance plan, the admission details, the own password change and the audit of denied access are implemented; findings of integration check 5 in `#236` added (FR-10.7, DR-04.4 with V32); walls and doors recorded as a known limitation (section 1.5) |
| Previous revision | 1.14 — 24 December 2026: demonstration data for every section of the application (DR-10.4, DR-17.2.7, DR-22.4); statuses updated after the merges of `#360` and `#362` to `#365` |
| Earlier revisions | 1.13 — 23 December 2026: Product Owner decisions of 23 December 2026: missed appointments get the status No-Show (US-16, V29; replaces decision 5 of `#234`), out-of-service beds get a maintenance plan and a worklist (US-24, V30), and admissions get a reason, a responsible physician and a discharge summary (US-23, V31); 1.12 — 22 December 2026: demonstration data for the laboratory (DR-19.6) and doctors with weekend hours in the emergency department (DR-10.4); V28 is merged (`#358`); 1.11 — 22 December 2026: walls and doors of the floor plan defined in the data model (DR-26.4, V28); statuses updated after the merge of `#356`; 1.10 — 22 December 2026: Product Owner decision on the appointments of a doctor who can no longer be booked, for example after the account is deactivated (FR-05.11, FR-12.8, DR-12.5; integration check in `#236`); the Administrator may also create medical reports (FR-17.3.11, `#324`); statuses updated after the merges of `#354` and `#355`; US-26 rewritten: `#352` is the base, and seven parts of `#340` are added to it after the laboratory screens (section 3.9, `#235`); data requirements for V22 to V26 added (DR-26.1 to DR-26.4); floor plan limitation removed (section 1.5); 1.9 — 22 December 2026: revisions 1.7 and 1.8 and the changes of `#344`, `#346` and `#348`, which `#352` had removed from `develop`, restored; the check-in migration of US-16 renumbered from V22 to V27, because `#352` uses V22 to V26; open decision on the two versions of US-26 recorded (section 3.9); status of 22 December 2026 added; 1.8 — 21 December 2026: the menu, home page, routes and page actions follow the current permissions of the signed-in role, read from the backend (`GET /api/v1/auth/session`), so a granted or revoked permission takes effect in open sessions without a new sign-in (FR-02.2, FR-02.3, FR-02.11, FR-02.12, FR-05.8; exception added to FR-01.7); the working-hours operations of US-10 described in the API contract; US-16 status updated after V22 was merged in `#346`; 1.7 — 21 December 2026: Product Owner decisions of 21 December 2026. The laboratory stories stay in the Final iteration and start now, with the backend shared by two developers; US-26 Dashboards, Interface Language and Ward Floor Plan added as a Could item (section 3.9, `#339`, `#340`); staff members change their own password and must replace a temporary one (FR-01.6 to FR-01.8, DR-01.6, `#341`); Final submission and demo date recorded; Final load 75 points; floor plan limitation added (section 1.5); role count in DR-01.1 corrected to eight; requirements for US-04, US-05, US-10 and US-16 added (sections 3.2, 3.4 and 3.8); statuses updated after `#332`, `#333` and `#336` to `#338`; 1.6 — 19 December 2026: denied access attempts (HTTP 403) are written to the audit log (FR-03.7 and acceptance checkpoint 6 of US-03, Product Owner decision of 19 December 2026, `#334`); Final load 67 points; traceability and the status of 19 December 2026 updated; 1.5 — 19 December 2026: issue statuses updated after the merges of 18 and 19 December 2026 (`#327` V19 and V20, `#312` frontend, `#329` backend with V21; `develop` merged into `main` in `#328` and `#330`); username change by the Administrator added as a Final change (`#331`, DR-01.2), Final load 66 points; V21 recorded as merged with the backend and verified by `db-tests/doctor_role_tests.sql` (DR-02.1); removal of a bed with admission history recorded (DR-24.1); Sprint 2 and Sprint 3 statuses of US-03, US-08 and US-17.1 corrected; 1.4 — 18 December 2026: Product Owner decisions of 18 December 2026 on bed management, physician shifts and a separate Doctor role. US-24 Manage Wards, Beds and Bed Status and US-25 Physician Shifts and On-Call Duty added to the Final iteration as Could items (sections 2.3, 3.7 and 3.8; V19 and V20); US-22 and US-23 changed (four bed statuses, the Nurse admits and discharges, a discharged bed waits for cleaning); Doctor role and Administrator screen access added to US-02 (V21, merged together with backend support); scope, stakeholders, constraints and traceability updated; 1.3 — 16 December 2026: Final iteration backlog added (section 2.3), with US-23 moved into the Final iteration as Could (Product Owner decision of 15 December 2026, `#173`); requirements and data requirements for US-19 to US-23 added (sections 3.6 and 3.7; V15 to V18, `#146`, `#166`, `#298`); Product Owner decisions on the Sprint 3 findings in `#234` added as Final iteration changes to US-11, US-14, US-15 and US-18 (follow-up issues `#302` to `#306`) and as known limitations (section 1.5); Sprint 2 and Sprint 3 issue statuses updated; scope, stakeholders and traceability updated for the Final iteration; 1.2 — 8 December 2026: Sprint 3 refined backlog added (section 2.2); data requirements for US-11 to US-18 added (`#183`, `#102`, `#117`, `#124`, `#131`, `#139`; V13 in `#284`); Sprint 2 issue statuses updated; scope and constraints updated for Sprint 3; list formatting of FR-02.6, FR-07.6 and FR-08.7 corrected; 1.1 — 2 December 2026: data requirements for US-01, US-06 and US-08 added (`#114`, `#177`, `#196`); US-03 issue status corrected; gender values recorded (Product Owner decision, `#254`) |
| Requirements owner | Hüseyin Tutak — Product Owner |
| Architecture owner | Habib Yazar — Technical Lead |
| QA owner | Yusuf Arda Şanlı |
| Repository | https://github.com/HabibYazar/SoftwareEngineering321 |
| API contract | [OpenAPI 3.1](../api/openapi.yaml) |
| Refined backlog | [Sprint 2 Refined Backlog](sprint-2/refined-backlog.md); Sprint 3 in section 2.2; Final iteration in section 2.3 |
| Quality specifications | [NFR and Quality Measures](sprint-2/quality-measures.md) |
| Verification | [Sprint 2 Integration Report](sprint-2/README.md); Sprint 3 integration checks and acceptance decisions in `#234` |

### 1.1 Purpose and scope

This SRS establishes the functional and quality requirements for the educational HMS Community prototype. Sprint 2 covered staff authentication, authorization, audit infrastructure, patient registration, search and update, and the clinician directory. Sprint 3 (Week 8 MVP) adds appointment management, the physician daily schedule, the outpatient examination and core electronic medical records. The Final iteration (Week 10) adds laboratory requests and results, audit log viewing, staff and working-hour administration, patient check-in and bed occupancy, and, as Could items, inpatient admission and discharge, ward and bed management, physician shifts, and dashboards with a Turkish and English interface.

All demonstration data must be synthetic. The application is not approved for clinical deployment.

### 1.2 Status interpretation

- **Implemented:** corresponding code exists in the integrated repository.
- **Verified:** a specified automated or local test has produced evidence.
- **Accepted:** the Product Owner has formally accepted the complete story.
- A merged PR or a passing build does not automatically mean that every acceptance criterion is verified or that the parent Issue should be closed.

The GitHub Issue states in this document were checked on 23 November 2026 and re-checked on 2, 8, 16, 19, 21 and 26 December 2026. Issue status and implementation evidence are deliberately tracked separately.

---

### 1.3 Stakeholders and operating context

- **Receptionists:** register, search and update patients; browse doctors; book, cancel and reschedule appointments; view bed occupancy and admissions.
- **Administrators:** hold every permission; manage staff accounts, permissions, working hours and shifts, wards and beds, and review the audit log.
- **Physicians (roles Physician and Doctor):** view their daily schedule, run examinations, keep the medical records of their patients, request laboratory tests and review the results, and admit and discharge patients.
- **Lab technicians:** see pending laboratory requests and enter results.
- **Nurses:** view bed occupancy and admissions, admit and discharge patients and change bed status.
- **Cleaning staff:** see the beds waiting for cleaning and mark them available.
- **Other staff:** authenticate and use functions allowed by the role-permission matrix.
- **Product Owner:** validates requirements and acceptance criteria.
- **QA team:** verifies requirements through reproducible tests.

### 1.4 External interfaces

- **Web interface:** React and TypeScript, served by Nginx.
- **REST API:** Spring Boot, JSON, `/api/v1` endpoints.
- **Authentication:** username/password login and Bearer session tokens.
- **Database:** PostgreSQL 17 with JDBC and Flyway migrations.
- **Future external systems:** laboratory devices and national healthcare integrations are outside the current implementation. Laboratory results are entered manually by a lab technician (US-20).

### 1.5 Assumptions and constraints

- Only synthetic demonstration records may be used.
- The prototype is not approved for clinical deployment.
- Protected operations require appropriate staff permissions.
- National ID uniqueness is enforced in the database.
- Architecture is a modular monolith with one backend deployment.
- Hospital local time is Europe/Istanbul: working hours, appointment slots and "today" in the physician schedule use it.
- The laboratory test catalog is a fixed list of 16 tests with general adult reference ranges for demonstration (V16). Ranges by age or sex and non-numeric results are outside the current scope.
- Inpatient care is limited to admission, discharge, bed status and the maintenance plan of a bed (US-23, US-24). Transfers of admitted patients between wards or beds and daily notes during the stay are outside the current scope.
- A physician shift is one record from its start to its end date and time; it may cross midnight and last several days (US-25). Recurring shift patterns are outside the current scope; the weekly working hours (US-10) remain the regular pattern.
- National ID: the API accepts any 11 digits; the checksum check in the user interface is an additional client-side check. All identities are synthetic (Product Owner decision 6 in `#234`).
- The Final submission and demo are on 27 December 2026 (Product Owner, 21 December 2026).
- Quality targets must not be reported as achieved without measurement evidence.

**Known limitations (Product Owner decisions in `#234`, 15 December 2026):**

- A past appointment that nobody marks stays `SCHEDULED` and can still be cancelled. Decision 5 (no no-show status) was replaced on 23 December 2026: the Receptionist or the Administrator can mark a missed appointment as No-Show (FR-16.8). This never happens automatically (DR-16.5).
- A completed examination has no addendum. The note can be written only while the examination is in progress, so from the Final iteration an examination is completed only after a note with a diagnosis has been saved (decision 1, FR-15.9).

**Known limitation of the Final iteration:** The floor plan has no walls and doors yet. The data model is ready (DR-26.4, V28), but the API contract and the editor do not support them (FR-26.9).

### 1.6 Requirement traceability

Every Sprint 2 parent story is associated with its GitHub Issue, implementation files, verification tests and relevant integration evidence in the [requirements traceability matrix](sprint-2/traceability-matrix.md).

Database requirements are numbered `DR-xx.y` after the story they serve and trace to that story's data sub-issue (owner `@huseyin-tutak`); US-04, US-12, US-13 and US-15 have no data sub-issue, so their requirements trace to the migration that implements them; US-16 has no data sub-issue either and traces to V27 and V29; US-20 and US-21 trace to the laboratory data sub-issue `#146`, which covers US-19 to US-21. They are implemented by the Flyway migrations (Sprint 3: V6 to V13; Final iteration: V14 to V21 and V27 to V31; V22 to V26 belong to `#352`, section 3.9, and V32 to `#373`, US-04) and verified by `db-tests/schema_tests.sql`, `db-tests/clinical_note_rules_tests.sql` (US-17.1), `db-tests/encounter_completion_tests.sql` (US-15), `db-tests/laboratory_tests.sql` (US-19 to US-21), `db-tests/patient_slot_ward_access_tests.sql` (DR-11.7, DR-22.2), `db-tests/admissions_tests.sql` (US-23), `db-tests/bed_management_tests.sql` (US-24), `db-tests/shift_tests.sql` (US-25), `db-tests/doctor_role_tests.sql` (DR-02.1), `db-tests/check_in_tests.sql` and `db-tests/no_show_tests.sql` (US-16), `db-tests/floor_plan_tests.sql` (DR-26.4), `db-tests/bed_maintenance_tests.sql` (DR-24.7 to DR-24.10) and `db-tests/admission_details_tests.sql` (DR-23.7 to DR-23.10). V32 (DR-04.4) is verified by the backend test `PostgresAuditLogApiTest`.

Requirements added by the Product Owner decisions on the Sprint 3 findings are listed under "Final Iteration Changes" in the story they change and trace to `#234` and to their follow-up issues (section 2.3). Requirements added by the Product Owner decisions of 18 December 2026 trace to `#313`, `#318`, `#323` and `#324` (section 2.3). The username change (DR-01.2) and the audit of denied access attempts (FR-03.7) of 19 December 2026 trace to `#331` and `#334`. The Product Owner decisions of 21 December 2026 trace to `#144`, `#151` and `#158` (laboratory), `#339` and `#340` (US-26) and `#341` (own password change, FR-01.6 to FR-01.8). The Product Owner decision of 22 December 2026 on the appointments of a doctor who can no longer be booked (FR-05.11, FR-12.8, DR-12.5) traces to the integration check in `#236`; the decision of the same day on the parts of `#340` in US-26 traces to `#235`, and the decision on medical reports by the Administrator (FR-17.3.11) to `#324`. The Product Owner decisions of 23 December 2026 trace to the stories they change: `#111` (missed appointments), `#173` (admission details) and `#313` (bed maintenance); their backend and frontend work was tracked in `#361`. FR-10.7 and DR-04.4 of 26 December 2026 trace to the findings of integration check 5 in `#236` (`#192`, `#152`).

## 2. Refined Product Backlog

### 2.1 Sprint 2

The Sprint 2 baseline contains seven parent user stories totaling **35 Story Points**: 32 Must-priority points and 3 Should-priority points. Technical sub-issues do not add separate Story Points.

| Story | Parent Issue | Epic | Priority | SP | Issue status | Implementation evidence |
|---|---|---|---|---:|---|---|
| US-01 Staff Login | [#107](https://github.com/HabibYazar/SoftwareEngineering321/issues/107) | EP-08 | Must | 5 | Closed — accepted 6 Dec 2026 | Login API and Docker authentication smoke test; QA `#125` |
| US-02 Role-Based Access | [#130](https://github.com/HabibYazar/SoftwareEngineering321/issues/130) | EP-08 | Must | 8 | Open | Security filters and automated tests; reports by the Administrator (`#324`) in `#373`; QA `#137` open |
| US-03 Audit Logging | [#140](https://github.com/HabibYazar/SoftwareEngineering321/issues/140) | EP-08 | Must | 5 | Open | Database audit schema and functions; backend `#145` closed on 16 Dec 2026; denied access attempts (`#334`) in `#369`; QA `#148` open |
| US-06 Register Patient | [#175](https://github.com/HabibYazar/SoftwareEngineering321/issues/175) | EP-01 | Must | 8 | Closed — accepted 6 Dec 2026 | Patient API, frontend and validation tests; QA `#184` |
| US-07 Search Patient | [#186](https://github.com/HabibYazar/SoftwareEngineering321/issues/186) | EP-01 | Must | 3 | Closed — accepted 6 Dec 2026 | Search API and frontend tests; QA `#191` |
| US-08 Update Patient | [#193](https://github.com/HabibYazar/SoftwareEngineering321/issues/193) | EP-01 | Should | 3 | Closed — 16 Dec 2026 | Update API, frontend and audit-related code; QA `#203` done |
| US-09 Doctor Directory | [#201](https://github.com/HabibYazar/SoftwareEngineering321/issues/201) | EP-03 | Must | 3 | Closed — 11 Dec 2026 | Directory API and Docker smoke test; QA `#206` and backend `#204` done |

**Acceptance status:** An open parent Issue must not be represented as formally accepted solely because its implementation was merged. Full acceptance remains subject to the Product Owner and QA review.

Detailed prioritization, dependencies, acceptance checkpoints and traceability are recorded in [refined-backlog.md](sprint-2/refined-backlog.md).

### 2.2 Sprint 3 (Week 8 MVP)

The Sprint 3 scope contains nine parent user stories totaling **35 Story Points**: 24 Must-priority points and 11 Should-priority points, as planned in [Product Backlog V3](sprint-1/backlog.md). Technical sub-issues do not add separate Story Points. All Sprint 3 data sub-issues are closed.

| Story | Parent Issue | Epic | Priority | SP | Issue status | Implementation evidence |
|---|---|---|---|---:|---|---|
| US-11 Create Appointment | [#181](https://github.com/HabibYazar/SoftwareEngineering321/issues/181) | EP-02 | Must | 8 | Closed — accepted 15 Dec 2026 | Booking with conflict-safe 15-minute slots works in the browser; QA `#190` |
| US-12 Cancel Appointment | [#174](https://github.com/HabibYazar/SoftwareEngineering321/issues/174) | EP-02 | Must | 2 | Closed — accepted 15 Dec 2026 | Cancellation releases the slot; QA `#180` |
| US-13 Reschedule Appointment | [#97](https://github.com/HabibYazar/SoftwareEngineering321/issues/97) | EP-02 | Should | 3 | Closed — accepted 15 Dec 2026 | Moving to a free slot works; QA `#100` |
| US-14 Physician Daily Schedule | [#101](https://github.com/HabibYazar/SoftwareEngineering321/issues/101) | EP-02 | Must | 3 | Closed — accepted 15 Dec 2026 | Own appointments in time order, cancelled rows marked; QA `#105` |
| US-15 Start and Complete Examination | [#106](https://github.com/HabibYazar/SoftwareEngineering321/issues/106) | EP-04 | Must | 3 | Closed — accepted 15 Dec 2026 | Database rules in V6, V8 and V13 (`#284`); backend `#108` (`POST /encounters`, `PATCH /encounters/{encounterId}`); QA `#110` |
| US-17.1 Examination Note and Diagnosis | [#116](https://github.com/HabibYazar/SoftwareEngineering321/issues/116) | EP-05 | Must | 5 | Closed — accepted 15 Dec 2026 | Note API, editor and ICD-10 subset (V8, V10, V11); QA `#121`; closed on 16 Dec 2026 with backend sub-issue `#119` |
| US-17.2 Medical History and Allergies | [#123](https://github.com/HabibYazar/SoftwareEngineering321/issues/123) | EP-05 | Must | 3 | Closed — accepted 15 Dec 2026 | History, allergies and allergy warning work in the browser; QA `#128` |
| US-17.3 Medication History and Reports | [#129](https://github.com/HabibYazar/SoftwareEngineering321/issues/129) | EP-05 | Should | 5 | Closed — accepted 15 Dec 2026 | Medications, text reports and PDF upload work in the browser; QA `#136` |
| US-18 View Patient History | [#138](https://github.com/HabibYazar/SoftwareEngineering321/issues/138) | EP-05 | Should | 3 | Closed — accepted 15 Dec 2026 | Data and indexes in V8; backend `#141` (`GET /patients/{patientId}/examinations`); QA `#143` |

**Status on 16 December 2026:** The Product Owner accepted all nine Sprint 3 stories on 15 December 2026, after QA verification and the integration checks in `#234` (round 4 and the final live run on main `7483b7c`). Eight stories are closed; US-17.1 stays open until its backend sub-issue `#119` is closed. The round 4 findings did not block acceptance. The Product Owner decisions on them are recorded as Final iteration changes in sections 3.3 to 3.5, as follow-ups in section 2.3 and as known limitations in section 1.5. US-17.1 was closed on 16 December 2026, together with `#119`.

### 2.3 Final Iteration (Week 10)

The Final iteration contains twelve parent user stories totaling **58 Story Points**: 12 Must-priority points, 11 Should-priority points and 35 Could-priority points. [Product Backlog V3](sprint-1/backlog.md) planned eight stories (35 points) and listed US-23 as Won't (this term); the Product Owner moved US-23 into the Final iteration as a Could item on 15 December 2026 (`#173`), added US-24 and US-25 as Could items on 18 December 2026 and US-26 as a Could item on 21 December 2026. Must items are delivered first; Should and Could items depend on the remaining capacity. Technical sub-issues do not add separate Story Points.

**Delivery order (Product Owner decisions of 21 December 2026):** The Final submission and demo are on 27 December 2026.

1. The laboratory stories US-19, US-20 and US-21 (Must) stay in scope and start now. `@Zmly007` and `@HabibYazar` share the backend work (`#147`, `#153`, `#160`). It was merged on 24 December 2026 (`#369`).
2. US-26 (Could) is accepted into the Final iteration. `#352` is its base. The parts taken from `#340` follow after the laboratory screens, in small pull requests from the current `develop` (Product Owner decision of 22 December 2026, `#235`).

| Story | Parent Issue | Epic | Priority | SP | Issue status | Implementation evidence |
|---|---|---|---|---:|---|---|
| US-19 Request Laboratory Tests | [#144](https://github.com/HabibYazar/SoftwareEngineering321/issues/144) | EP-06 | Must | 5 | Open | Data model V16 (`#297`); backend `#147` in `#369`; the request form `#149` uses the API since `#369`; QA `#150` open |
| US-20 Enter Laboratory Results | [#151](https://github.com/HabibYazar/SoftwareEngineering321/issues/151) | EP-06 | Must | 5 | Open | Data model V16 (`#297`); backend `#153` in `#369`; the worklist and result form `#155` use the API since `#369`; QA `#156` open |
| US-21 View Laboratory Results | [#158](https://github.com/HabibYazar/SoftwareEngineering321/issues/158) | EP-06 | Must | 2 | Open | Data model V16 (`#297`); backend `#160` in `#369`; the results in the examination `#161` use the API since `#369`; QA `#162` open |
| US-04 View Audit Log | [#152](https://github.com/HabibYazar/SoftwareEngineering321/issues/152) | EP-08 | Should | 3 | Open | Audit storage from Sprint 2 (V2); backend `#154` (`#329`) and frontend `#157` closed; activity chart with one audited read in `#373` (V32); QA `#159` open |
| US-05 Manage Staff Accounts and Permissions | [#163](https://github.com/HabibYazar/SoftwareEngineering321/issues/163) | EP-08 | Should | 8 | Open | Data `#165`, backend `#167` (`#329`) and frontend `#169` closed; username change `#331` and own password change `#341` (`#369`) closed; menus follow the current permissions (FR-02.11) since revision 1.8; doctors who can no longer be booked are marked (FR-12.8) since `#373`; QA `#172` open |
| US-10 Define Doctor Working Hours | [#192](https://github.com/HabibYazar/SoftwareEngineering321/issues/192) | EP-03 | Could | 5 | Open | Data `#194`, backend `#195` and frontend `#198` closed; administrator write access and the overlap rule in V14 (`#292`); protection against simultaneous changes (FR-10.7) in `#373`; QA `#199` open |
| US-16 Patient Check-in | [#111](https://github.com/HabibYazar/SoftwareEngineering321/issues/111) | EP-04 | Could | 2 | Open | Data model V27 (Waiting) and V29 (No-Show) with `db-tests/check_in_tests.sql` and `db-tests/no_show_tests.sql`; backend `#112` in `#369`, cancellation of a waiting appointment in `#373` and `#376`; frontend `#113` closed; QA `#115` open |
| US-22 View Bed Occupancy | [#164](https://github.com/HabibYazar/SoftwareEngineering321/issues/164) | EP-07 | Could | 5 | Open | Wards and beds in V15 (`#292`); role access in V17 (`#307`); four bed statuses in V19 (`#327`); data `#166`, backend `#168` (`#329`) and frontend `#170` closed; QA `#171` open |
| US-23 Admit and Discharge Patient | [#173](https://github.com/HabibYazar/SoftwareEngineering321/issues/173) | EP-07 | Could | 8 | Open | Data model V18 (`#307`); Nurse access and bed cleaning in V19 (`#327`); data `#298`, backend `#299` (`#329`) and frontend `#300` closed; reason, responsible physician and discharge summary (V31) in `#369` and `#370`; QA `#301` open |
| US-24 Manage Wards, Beds and Bed Status | [#313](https://github.com/HabibYazar/SoftwareEngineering321/issues/313) | EP-07 | Could | 5 | Open | Data model V19 (`#327`) with `db-tests/bed_management_tests.sql`; data `#314`, backend `#315` (`#329`) and frontend `#316` closed; maintenance plan and worklist (V30) in `#369` and `#370`; QA `#317` open |
| US-25 Physician Shifts and On-Call Duty | [#318](https://github.com/HabibYazar/SoftwareEngineering321/issues/318) | EP-03 | Could | 5 | Open | Data model V20 (`#327`) with `db-tests/shift_tests.sql`; data `#319`, backend `#320` (`#329`) and frontend `#321` closed; QA `#322` open |
| US-26 Dashboards, Interface Language and Ward Floor Plan | [#339](https://github.com/HabibYazar/SoftwareEngineering321/issues/339) | Cross-cutting | Could | 5 | Closed — 24 Dec 2026 | Base in `#352`; the other parts of `#340` in `#360`, `#363` and `#364`, except walls and doors, which exist only in the data model (V28, FR-26.9); no separate QA issue (section 3.9) |

**Follow-ups from Sprint 3 acceptance (`#234`):** The Product Owner decisions of 15 December 2026 change accepted Sprint 3 stories. Each follow-up has its own Final issue; the estimates (8 points: 4 Must, 4 Should) are used for sprint planning and are not counted again as Story Points of the parent stories. The planned Final load was therefore 51 points; with US-24, US-25, US-26 and the changes of 18 to 21 December 2026 below it is 75 points.

| Follow-up | Issue | Parent stories | Areas | Priority | Estimate | Requirements |
|---|---|---|---|---|---:|---|
| Complete an examination only after a note with a diagnosis is saved (decision 1) | [#302](https://github.com/HabibYazar/SoftwareEngineering321/issues/302) | US-15 | Backend, frontend | Must | 2 | FR-15.9 |
| One active appointment per patient per start time (decision 4) | [#305](https://github.com/HabibYazar/SoftwareEngineering321/issues/305) | US-11, US-13 | Data, backend, frontend | Must | 2 | DR-11.7, FR-11.10 |
| Date selector on the physician schedule (decision 2) | [#303](https://github.com/HabibYazar/SoftwareEngineering321/issues/303) | US-14 | Frontend | Should | 1 | FR-14.10 |
| No start on a future day; history shows the appointment time (decision 3) | [#304](https://github.com/HabibYazar/SoftwareEngineering321/issues/304) | US-15, US-18 | Backend, frontend | Should | 2 | FR-15.10, FR-18.10 |
| Appointment screens for the Administrator (QA note on `#190`) | [#306](https://github.com/HabibYazar/SoftwareEngineering321/issues/306) | US-11, US-12, US-13 | Frontend | Should | 1 | FR-11.9 |

**Changes of 18 and 19 December 2026 (Product Owner decisions):** The team asked for complete bed control for the Administrator, multi-day physician shifts, a visible Doctor role and Administrator access to every screen. US-24 and US-25 above cover beds and shifts. On 19 December 2026 the integration check in `#236` found that the Administrator cannot change a username yet (DR-01.2), and a review of the audit log found that denied access attempts are not recorded, so FR-03.7 was added. The other changes are estimated like the `#234` follow-ups (6 points: 2 Must, 4 Should).

| Change | Issue | Parent stories | Areas | Priority | Estimate | Requirements |
|---|---|---|---|---|---:|---|
| Doctor as a separate role with the same permissions as Physician | [#323](https://github.com/HabibYazar/SoftwareEngineering321/issues/323) | US-02, US-05 | Data, backend, frontend | Must | 2 | FR-02.1, DR-02.1 |
| Every screen and action for the Administrator, including clinical records, prescriptions and laboratory results | [#324](https://github.com/HabibYazar/SoftwareEngineering321/issues/324) | US-02 | Frontend | Should | 2 | FR-02.10 |
| The Administrator changes a staff member's username (integration check in `#236`) | [#331](https://github.com/HabibYazar/SoftwareEngineering321/issues/331) | US-05 | Backend, frontend | Should | 1 | DR-01.2 |
| Denied access attempts (HTTP 403) are written to the audit log | [#334](https://github.com/HabibYazar/SoftwareEngineering321/issues/334) | US-03 | Backend | Should | 1 | FR-03.7 |

**Change of 21 December 2026 (Product Owner decision):** An administrator sets a temporary password for a new account and for a password reset. The database marks it as temporary (`must_change_password`), but the application did not ask the staff member to replace it and offered no way to change a password. The change was merged in `#369`. It is estimated like the follow-ups above (3 points, Should).

| Change | Issue | Parent stories | Areas | Priority | Estimate | Requirements |
|---|---|---|---|---|---:|---|
| Staff members change their own password; a temporary password must be replaced after sign-in | [#341](https://github.com/HabibYazar/SoftwareEngineering321/issues/341) | US-01, US-05 | Backend, frontend | Should | 3 | FR-01.6 to FR-01.8, DR-01.6 |

**Change of 22 December 2026 (Product Owner decision):** The integration check in `#236` found that the appointments of a deactivated doctor stay scheduled, but the appointment screen no longer shows the doctor, so nobody can cancel them there. An account can still be deactivated at any time. The appointments stay unchanged, and the Receptionist or the Administrator finds and cancels them (US-05: FR-05.11; US-12: FR-12.8 and DR-12.5). `#356`, merged on 22 December 2026, contains a first version of this lookup; the mark for unavailable doctors followed in `#373` (FR-12.8). The change is part of US-05 and has no separate estimate. The same check found that the Administrator sees the form for medical reports but gets an error (403) on saving. The Administrator may create reports (US-17.3: FR-17.3.11, `#324`); the backend was changed in `#373`.

**Changes of 23 December 2026 (Product Owner decisions):** Three gaps in finished screens are closed. The changes are optional (Could) and are not part of the planned Final load. The data model was merged first (`#362`), the backend and the screens on 24 and 25 December 2026 (`#369`, `#370`); `#361` is closed.

| Change | Parent story | Areas | Requirements |
|---|---|---|---|
| Missed appointments get the status No-Show instead of staying Scheduled | US-16 (`#111`) | Data (V29), backend, frontend | FR-16.8 to FR-16.11, DR-16.5 to DR-16.7 |
| An out-of-service bed has a responsible person and an expected end date; worklist for maintenance | US-24 (`#313`) | Data (V30), backend, frontend | FR-24.5 to FR-24.8, DR-24.7 to DR-24.10 |
| An admission has a reason and a responsible physician; a discharge has a summary | US-23 (`#173`) | Data (V31), backend, frontend | FR-23.7 to FR-23.11, DR-23.7 to DR-23.10 |

**Status on 16 December 2026:** The data models for the laboratory stories (V16, `#297`), the patient slot rule and ward access (V17, `#307`) and admissions (V18, `#307`) are merged into `develop` with their database acceptance tests. The data part of `#305` is therefore in place. No Final story has been implemented end to end yet.

**Status on 18 December 2026:** V19 (US-24) and V20 (US-25) are proposed with their database acceptance tests. V21 (Doctor role) is ready but is merged only together with backend support, because the backend maps every role row of the database to its own role list.

**Status on 19 December 2026:** V19 and V20 are merged into `develop` (`#327`). The backend for US-22 to US-25 and for `#302`, `#304`, `#305` and `#323` is merged in `#329`, together with V21 (Doctor role); the frontend for `#157`, `#169`, `#170`, `#198`, `#302`, `#303`, `#304` and `#306` is merged in `#312`. `develop` is merged into `main` (`#328`, `#330`). The database acceptance tests for the Doctor role are in `db-tests/doctor_role_tests.sql`. The laboratory stories, US-16, the screens for US-23, US-24, US-25 and the Doctor role, and `#324`, `#331` and `#334` are still open; no Final story has been through QA yet.

**Status on 21 December 2026:** The username change is merged (`#332` backend). `#337` added the screens for US-23, US-24, US-25, the Doctor role, the username change and the Administrator's access to every screen. `develop` is merged into `main` (`#338`). The laboratory backend has not started, and in live operation the laboratory screens show that the function is unavailable: the API contract has no operations yet for the test catalog, the list of pending requests and the requests of an examination, and its result fields and statuses differ from the data model (section 3.6, V16). V22 (US-16) is proposed with its database acceptance test. US-16, `#334` and `#341` are open; no Final story has been through QA yet.

**Status on 22 December 2026:** `#352` (floor plan editor, dashboards, audit export; V22 to V26) was merged into `develop` and `main` (`#353`) from an older copy and removed the changes of `#344` to `#346` and `#348`. The data, the documents, the backend and the API contract were restored in `#354`, the frontend part of `#348` in `#355`; both were merged into `develop` on the same day. The laboratory backend has not started.

**Status on 24 December 2026:** The remaining parts of `#340` except walls and doors are merged (`#360`, `#363`, `#364`), and `develop` is merged into `main` (`#365`). The data part of the changes of 23 December 2026 is merged (`#362`, V29 to V31); their backend and screens are open (`#361`). The laboratory backend has not started, so the laboratory screens show that the function is unavailable although the demonstration data contains requests and results.

**Status on 26 December 2026:** `#369` (24 December) added the backend for the laboratory, check-in, No-Show, the maintenance plan and the admission details, the own password change (`#341`) and the audit of denied access attempts (`#334`); `#370` (25 December) completed the screens. Integration check 5 in `#236` (develop `4276bf6`) passed except for two errors: a waiting appointment could not be cancelled (`#112`), and the Administrator could not save a medical report (`#324`). Both were corrected on 26 December in `#373` and `#376`, and `#373` also covers the smaller findings of the check. `#375` runs all database acceptance tests and a start-up test of the backend in CI. All parts of the Final stories are implemented except walls and doors in the floor plan (FR-26.9). The QA issues of US-02 to US-05, US-10, US-16 and US-19 to US-25 are still open, so these stories are not accepted yet. The merge of `develop` into `main` for the submission follows after this revision.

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
* **DR-01.1 (Role Catalogue):** The database shall store exactly the eight roles of US-02 (seven until V21 added Doctor), with codes equal to the OpenAPI `LoginResponse.role` values.
* **DR-01.2 (Accounts):** Each staff member shall have at most one user account with a unique, case-insensitive username that only an administrator can change.
* **DR-01.3 (Password Storage):** Passwords shall be stored only as BCrypt or Argon2 hashes; any other value shall be rejected (`HV001`).
* **DR-01.4 (Sessions):** Sessions shall store only the SHA-256 hash of the token. Logout shall end the session so that the token is rejected immediately; an administrator shall be able to end any session.
* **DR-01.5 (Inactive Accounts):** No session shall be created for a deactivated account (`HS003`).

##### Final Iteration Changes (Product Owner decision of 21 December 2026, `#341`)

- **FR-01.6 (Own Password Change):** Every signed-in staff member shall be able to change their own password by entering the current password once and the new password twice. The new password follows the rule for passwords set by an administrator (at least 12 characters, at most 72 bytes) and differs from the current one.
- **FR-01.7 (Temporary Password):** After sign-in with a password that an administrator has set, for a new account or a reset, the application shall show only the password change screen. Until the password has been changed, the backend shall reject every other operation except sign-out and reading the own session (`GET /api/v1/auth/session`, FR-02.12) with HTTP 403 and the code `PASSWORD_CHANGE_REQUIRED`.
- **FR-01.8 (Password Feedback):** The frontend shall show a clear message when the current password is wrong, the new password breaks the rule or the two entries differ. After a successful change the staff member continues in the same session.
* **DR-01.6 (Password Change Data):** An account shall carry the mark `must_change_password`, set when an administrator creates the account or resets its password. `auth_validate_session` returns the mark with every request; `auth_change_own_password` stores the new hash, clears the mark, keeps the current session, ends the other sessions of the account and writes an audit event. Available since V1 and V2, so no migration is needed; verified by `db-tests/schema_tests.sql`.

**Verification Method:** Test a new account and a reset account that must change the password first, a direct API call before the change, a voluntary change, a wrong current password, a short new password, different entries, the end of the other sessions and the audit event without any password.

---

#### US-02: Role-Based Access Control (`#130` — Frontend `#135`)

**Owner:** `@ardaservetusta-lang`

**User Story:** As an administrator, I want each function to be restricted by role so that users can only perform authorized actions.

**Functional Requirements:**

- **FR-02.1 (Supported Roles):** The frontend shall recognize eight roles: Administrator, Receptionist, Physician, Doctor, Nurse, Patient Care Assistant, Lab Technician and Cleaning Staff. Doctor was added by Product Owner decision of 18 December 2026 (DR-02.1).
- **FR-02.2 (Permission Matrix):** The frontend shall determine access permissions from the current permissions of the signed-in role in the database role-permission matrix, which it reads from the backend at sign-in and after a page reload (FR-02.12). Any unspecified permission shall be denied by default. The demo sign-in without a server uses the Product Owner-approved default matrix.
- **FR-02.3 (Menu Visibility):** The frontend shall hide navigation items, home page cards and workflow actions that are not authorized for the signed-in user's role, and shall show those that are.
- **FR-02.4 (Protected Routes):** The frontend shall prevent unauthorized access through direct URLs, browser history navigation and page refresh.
- **FR-02.5 (Authorization Errors):** The frontend shall handle applicable HTTP 401 responses by invalidating the current client session and HTTP 403 responses by displaying an access-denied message without incorrectly logging the user out.
- **FR-02.6 (Physician Patient Access):** The frontend shall allow authorized Physicians to search patients and view existing patient profiles according to the approved `PATIENT_VIEW` permission.
- **FR-02.7 (Permission Separation):** The frontend shall distinguish patient viewing permissions from patient registration and updating permissions.
- **FR-02.8 (Physician Write Restrictions):** The frontend shall prevent Physicians from accessing patient registration and demographic editing workflows, including through direct navigation.
- **FR-02.9 (Existing Role Permissions):** The frontend shall preserve the approved patient registration and editing permissions of Administrator and Receptionist roles.

**Requirement Change Reference:** V12 permission migration, PR #278 and frontend PR #282.

**Verification Method:** Test every role, menu visibility, direct URL access, refresh, browser navigation, session expiration and HTTP 401/403 responses.

**Integration status:** The backend enforces database-backed permissions using Spring Security. Role-aware frontend routing is implemented. Full role-by-role negative authorization testing and Product Owner acceptance remain separate checkpoints.

##### Final Iteration Changes (Product Owner decisions of 18 December 2026)

- **FR-02.10 (Administrator Access):** The Administrator holds every permission, so the frontend shall offer the Administrator every screen and action, including clinical records, prescriptions and medication history, medical reports (FR-17.3.11), laboratory results, admissions, bed management and shifts (`#324`).
* **DR-02.1 (Doctor Role):** A Doctor role (code `Doctor`, Turkish name "Doktor") shall exist next to Physician. Both roles belong to the physician category: they can be assigned to departments, appear in the doctor directory, be booked, run examinations and hold shifts. The Doctor role starts with exactly the permissions of Physician; the Administrator can change the permissions of the two roles separately (US-05). Implemented by V21, merged together with the backend and OpenAPI support for the new role in `#329` (`#323`), and verified by `db-tests/doctor_role_tests.sql`.

##### Final Iteration Changes (Product Owner decision of 21 December 2026)

- **FR-02.11 (Permission Changes):** When the Administrator grants or revokes a permission (FR-05.8), the menu, home page cards, routes and page actions of open sessions of that role shall follow without a new sign-in: when the window regains focus or becomes visible, after a request refused with HTTP 403, and at least once a minute while the window is visible. A page whose permission is revoked shall close, return to the home page and say why; a newly granted page shall appear in the menu. A page whose own permission is granted but which needs another one, for example the doctor list for working hours, shall name the missing permission instead of failing. Where a requirement offers a screen only to one role, it describes the default matrix; the screen follows the permission named for it in the data requirements and the API contract. The backend still checks every request (FR-02.5).
- **FR-02.12 (Session Permissions):** The backend shall provide `GET /api/v1/auth/session` for every signed-in user, without a further permission. It returns the username, role, session expiry and the codes of all permissions the role currently holds in the database (`has_permission`; all codes for the Administrator), including permissions the backend does not use yet. An invalid or ended session receives HTTP 401. If the permissions cannot be read at sign-in, the sign-in fails and the new session is ended.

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
- **FR-03.7 Denied Access:** Every HTTP 403 response to a signed-in staff member shall write one audit event with the action `PERMISSION_DENIED` and the result `DENIED`: the user, role and session, and in the details the HTTP method, the path without the query string and the missing permission when known. This covers permission checks in the backend and in the database (`HA403`, `HC002`). The event is kept although the refused action changes nothing. Requests without a valid session (HTTP 401) are not recorded this way. Added by Product Owner decision of 19 December 2026 (`#334`); the database supports it since V2.

**Acceptance checkpoints:**

1. Required audit attributes are persisted.
2. Security events and supported data mutations are traceable.
3. Unauthorized audit modification is rejected.
4. Sensitive credentials are excluded from audit payloads.
5. Archive integrity can be verified.
6. Denied access attempts (HTTP 403) are traceable (FR-03.7).

**Verification:** Database migration V2, audit-related database tests and [data requirements](SRS-data-requirements.md). The complete acceptance checklist still requires QA/PO confirmation; closure of the technical issue alone is not evidence of end-to-end coverage.

---

#### US-04: View Audit Log (`#152`)

Planned for the Final iteration (Should). Reads the events that US-03 records.

**User Story:** As an administrator, I want to view and filter the audit log so that I can investigate system activity.

##### Frontend Requirements (`#157` — Owner: `@ardaservetusta-lang`)

- **FR-04.1 (Access):** The frontend shall offer the audit log only to the Administrator. Other roles shall neither see the menu item nor open the screen through a direct URL.
- **FR-04.2 (Filters):** The Administrator shall be able to filter events by username, action type, start date and end date, alone or together, and to clear the filters. The action types come from the action catalogue of the database.
- **FR-04.3 (Dates):** Both dates are calendar days in hospital time (Europe/Istanbul) and are included in the result. The frontend shall reject an end date before the start date with a message and without a search.
- **FR-04.4 (Event Information):** Each event shall show its time in hospital time, the username and role of the actor, the action, the result (`SUCCESS`, `FAILURE` or `DENIED`) and the type of the affected record. The newest event comes first. The list does not show the recorded changes; the details of one event show them with the masking of DR-26.3.
- **FR-04.5 (Paging):** The screen shall show the total number of matching events and 100 events per page, with previous and next actions.
- **FR-04.6 (Read Only and Feedback):** The screen shall offer no action that changes or deletes an event. It shall show loading, empty and error states; an unknown username gives an empty result, not an error.

**Verification Method:** Test each filter alone and all filters together, events just before and after midnight in hospital time, an end date before the start date, an unknown username, paging over more than 100 events, and access for each role through the menu, a direct URL and the API.

##### Dependent Data Requirements (V2, V32; no data sub-issue — Owner: `@huseyin-tutak`)
* **DR-04.1 (Search):** The database function `audit_search` shall filter events by account, action and time range and return them newest first with the total number of matches. Archived events that have been restored (FR-03.6) shall be included.
* **DR-04.2 (Access):** Reading the log requires `AUDIT_LOG_VIEW` (`HA403`), which the migrations grant only to the Administrator. The application reads the log only through database functions: this one, the search and export of DR-26.3 and the counts of DR-04.4.
* **DR-04.3 (Audited Reading):** Every search shall itself be logged (`AUDIT_LOG_VIEWED`) with its filter values.
* **DR-04.4 (Activity Counts, V32):** For the chart of the last 24 hours (FR-26.1), the database function `audit_activity_counts` shall return only the number of events by hour and result, for a period of at most 31 days, including restored archived events. It requires `AUDIT_LOG_VIEW` (`HA403`). One read of the chart is logged as one event (`AUDIT_LOG_VIEWED`), however many events are counted. Added after integration check 5 in `#236`: before, the chart read all events page by page, and every page wrote its own audit event.

---

#### US-05: Manage Staff Accounts and Permissions (`#163`)

Planned for the Final iteration (Should).

**User Story:** As an administrator, I want to manage staff accounts and role permissions within the system so that access can be fully controlled from the application.

##### Frontend Requirements (`#169` — Owner: `@ardaservetusta-lang`)

- **FR-05.1 (Access):** The frontend shall offer staff management only to the Administrator.
- **FR-05.2 (Staff List):** The Administrator shall see every staff account with name, username, role and status, and the department of physicians and doctors, and shall be able to search the list.
- **FR-05.3 (Create Account):** The Administrator shall be able to create an account with username, first name, last name, optional title, role and temporary password. A username has 3 to 50 characters: lowercase English letters, digits, dots, underscores or dashes. A password has at least 12 characters and at most 72 bytes.
- **FR-05.4 (Edit Account):** The Administrator shall be able to change the name, title, role and username (DR-01.2). If another administrator has changed the account in the meantime, the change shall be rejected with a message and nothing is overwritten.
- **FR-05.5 (Deactivate and Reactivate):** The Administrator shall be able to deactivate and reactivate an account after a confirmation. A deactivated user cannot sign in, and open sessions of the account end.
- **FR-05.6 (Password Reset):** The Administrator shall be able to set a new temporary password for an account after a confirmation. The user replaces it after sign-in (FR-01.7).
- **FR-05.7 (Administrator Safeguards):** The frontend shall not offer the Administrator to deactivate their own account or change their own role, and shall show a clear message when the server refuses to remove the last active administrator.
- **FR-05.8 (Permission Matrix):** The Administrator shall see the permissions of every role and be able to grant or revoke each one after a confirmation. The permissions of the Administrator role cannot be revoked. A change applies from the next request, without a new sign-in or deployment; open sessions of the role show the changed menu within one minute, or at once when the window regains focus (FR-02.11).
- **FR-05.9 (Departments):** The Administrator shall be able to add a department and to assign a physician or doctor to one active department, change the assignment or remove it. A name that already exists is rejected with a message; upper and lower case, including Turkish letters, count as equal.
- **FR-05.10 (Feedback):** Messages for invalid values shall name the field. A failed request shall never be shown as successful. Passwords shall not appear in lists, messages or logs.
- **FR-05.11 (Doctor with Upcoming Appointments):** The Administrator shall be able to deactivate the account of a physician or doctor who has upcoming appointments. The deactivation does not cancel or move them; they stay available for cancellation (FR-12.8, DR-12.5). Product Owner decision of 22 December 2026 (`#236`).

**Verification Method:** Test creating, editing, deactivating and reactivating an account, sign-in after each step, a duplicate and an invalid username, a short password, the own account and the last administrator, two administrators editing the same account, a granted and a revoked permission with an affected user, a duplicate department name, assignments for each role, a deactivated doctor with an upcoming appointment, and access for each role.

**Integration status:** The backend applies a changed permission from the next request, and `GET /api/v1/auth/session` returns the current permissions of the role (FR-02.12). The frontend part (FR-02.11) was merged in `#348`, removed by `#352` and restored in `#355`. In a local Docker check of `#348` on 21 December 2026, a permission granted to the Nurse role appeared in the menu of an open nurse session within one minute without a new sign-in, the open page closed with a message when the permission was revoked, and a page missing a second permission named it. QA acceptance (`#172`) remains open.

##### Dependent Data Requirements (`#165`, V1 and V21 — Owner: `@huseyin-tutak`)
The numbers correspond to FR-05.1 to FR-05.5 in the [data requirements](SRS-data-requirements.md).

* **DR-05.1 (Permission Matrix):** The role–permission matrix shall be stored as editable rows. The Administrator role holds every permission, and none can be removed from it (`HS005`). Changing the matrix requires `ROLE_PERMISSION_MANAGE`.
* **DR-05.2 (Account Lifecycle):** Accounts can be deactivated and reactivated. Deactivation, a role change and a password reset shall end the sessions of the account. Managing accounts requires `STAFF_ACCOUNT_MANAGE`.
* **DR-05.3 (Administrator Safety):** An administrator cannot deactivate or delete their own account (`HS002`). The last active administrator cannot be deactivated, deleted or given another role (`HS001`).
* **DR-05.4 (Departments):** Department names shall be unique without regard to case. Only staff of the physician category (Physician or Doctor, DR-02.1) can be assigned, each to one active department (`HS004`). A change to a role outside this category removes the assignment. Managing departments requires `DEPARTMENT_MANAGE`.
* **DR-05.5 (Deletion with Reason):** Permanent deletion of a staff member or an account requires `STAFF_DELETE` and a reason of 1 to 1000 characters (`HV001`), stored in the deletion register and the audit log. The database supports it; the application offers deactivation only.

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
* **DR-11.5 (Working Hours):** The whole slot shall fall within one of the physician's working-hour periods for that weekday in hospital time (`HB004`). Working hours are stored per ISO weekday in quarter-hour steps; in Sprint 3 they come from seed data, and managing them is US-10 (Final). From V14 the Administrator (`DEPARTMENT_MANAGE`) can change them, and a physician's periods on the same weekday cannot overlap (`HB006`). From V20 a slot is also bookable when it lies completely inside one of the physician's shifts (DR-25.3).
* **DR-11.6 (Creation):** A new appointment shall have the status `SCHEDULED`. Only roles holding `APPOINTMENT_CREATE` (Receptionist and Administrator) may create one (`HA403`). Creation shall be audited (US-03).

##### Final Iteration Changes (`#234` — Product Owner decisions of 15 December 2026)
* **DR-11.7 (One Appointment per Patient and Time):** A patient shall not have two non-cancelled appointments with the same start time, also not with different physicians. Booking or moving an appointment onto such a time shall be rejected with 409, also when two requests arrive at the same time. A cancelled appointment does not block the time. Enforced by V17 (decision 4, `#305`).
- **FR-11.9 (Administrator Access):** The frontend shall also offer the appointment booking, cancellation and rescheduling screens to the Administrator, who holds every permission; the backend already allows these operations (QA note on `#190`, `#306`).
- **FR-11.10 (Patient Already Booked):** The booking and rescheduling forms shall show a clear message when the patient already has an appointment at the selected time (DR-11.7). The backend shall report this case with its own error code, separate from `SLOT_UNAVAILABLE` (`#305`).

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
* **DR-12.1 (Allowed Transition):** Only a `SCHEDULED` appointment, and since the Final iteration also a `WAITING` one (DR-16.2), may be cancelled; cancelling an appointment in any other status, including one that is already cancelled, shall be rejected (409 `APPOINTMENT_STATE_CONFLICT`, `HB001`). Only roles holding `APPOINTMENT_CANCEL` (Receptionist and Administrator) may cancel (`HA403`).
* **DR-12.2 (Released Slot):** A cancelled appointment shall remain stored with the status `CANCELLED` and shall no longer occupy its slot, so the slot can be booked again.
* **DR-12.3 (No Deletion):** The application shall not delete appointments. An appointment is removed only together with its patient, by an administrator, with a recorded reason (US-03).
* **DR-12.4 (Audit):** A cancellation shall be logged as its own action (`RECORD_CANCEL`) with the previous and new status.

##### Final Iteration Changes (Product Owner decision of 22 December 2026, `#236`)
- **FR-12.8 (Physician Who Can No Longer Be Booked):** The frontend shall let the Receptionist and the Administrator find the appointments of a physician or doctor who can no longer be booked because the account is deactivated, the department assignment is removed or the role has changed. The screen shall mark this person as no longer available. The appointments can be viewed and, while they are `SCHEDULED`, cancelled; booking and rescheduling shall not be offered. The patient gets a new appointment with another physician.
* **DR-12.5 (Appointments Stay Unchanged):** When a physician can no longer be booked (DR-11.3), the existing appointments keep their time, physician and status. A `SCHEDULED` one can be cancelled (DR-12.1), but not moved (DR-13.3). The existing rules of V6 and V20 cover this; no migration is needed.

**Verification Method:** Book an appointment, deactivate the doctor, find and cancel the appointment, and check that no new appointment and no new time can be chosen for this doctor. Repeat it with a removed department assignment.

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
* **DR-13.3 (Same Slot Rules):** The new time shall meet DR-11.1 to DR-11.5 and, from the Final iteration, DR-11.7.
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

##### Final Iteration Changes (`#234` — Product Owner decisions of 15 December 2026)
- **FR-14.10 (Date Selection):** The physician schedule shall have a date selector that opens on today, with previous-day and next-day actions, so that an examination left unfinished on an earlier day can be opened and completed. The schedule API already accepts a date (decision 2, `#303`).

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

##### Final Iteration Changes (`#234` — Product Owner decisions of 15 December 2026)
- **FR-15.9 (Diagnosis Before Completion):** An examination shall be completed only after its note has been saved with a diagnosis (an ICD-10 code or diagnosis text, US-17.1). Otherwise the backend shall reject completion with 409, and the appointment and the encounter stay `IN_EXAMINATION`. The Complete action stays disabled until such a note has been saved; unsaved changes in the form do not count. There is no addendum after completion (decision 1, `#302`).
- **FR-15.10 (Start Day):** An appointment whose day in hospital time is after today shall not be started (409, no change). Appointments of today, at any time of the day, and past appointments can be started, so late entries from paper records remain possible. The rule is checked in the backend service, not in the database (decision 3, `#304`).

#### US-16: Patient Check-in (`#111`)

Planned for the Final iteration (Could). The laboratory stories (Must) come first.

**User Story:** As a receptionist, I want to mark a patient as arrived so that the physician knows who is waiting.

##### Frontend Requirements (`#113` — Owner: `@ardaservetusta-lang`)

- **FR-16.1 (Check-in):** The frontend shall let the Receptionist mark a scheduled appointment of the current day as arrived. Appointments of other days or with another status shall not offer the action.
- **FR-16.2 (Waiting Status):** After a successful check-in the appointment list shall show the status Waiting. The physician's daily schedule shall show it as a readable label at the next load or refresh; the order by appointment time stays (FR-14.3).
- **FR-16.3 (Start from Waiting):** The physician shall be able to start the examination of a waiting patient as in US-15. Check-in is not a condition for the start: a scheduled appointment can still be started directly, for example for late entries (FR-15.10).
- **FR-16.4 (Patient Leaves):** A waiting appointment can be cancelled like a scheduled one (US-12), but it cannot be rescheduled.
- **FR-16.5 (Feedback):** The frontend shall show a clear message when a check-in is rejected and shall not show the patient as waiting in that case.

##### Backend Requirements (`#112` — Owner: `@Zmly007`)

- **FR-16.6 (Check-in Operation):** The backend shall provide an operation that changes a scheduled appointment to `WAITING`. An appointment whose day in hospital time is not today, or whose status is not `SCHEDULED`, shall be rejected with 409 and stay unchanged.
- **FR-16.7 (Status in the API):** The API contract shall list `WAITING` as an appointment status. The operations for starting an examination (US-15) and for cancelling (US-12) shall accept it.

**Verification Method:** Test check-in today, for another day, twice and for a cancelled appointment; the status in the reception list and in the physician's own schedule; starting with and without check-in; cancelling and rescheduling a waiting appointment; access for each role and the audit entry.

##### Dependent Data Requirements (V27, no data sub-issue — Owner: `@huseyin-tutak`)
* **DR-16.1 (Waiting Status):** An appointment shall have the additional status `WAITING`. A waiting appointment occupies its slot for the physician and for the patient like a scheduled one (US-11).
* **DR-16.2 (Allowed Changes):** In addition to DR-12.1 and DR-15.1, an appointment may change from `SCHEDULED` to `WAITING`, from `WAITING` to `IN_EXAMINATION` (only its own physician, `ENCOUNTER_MANAGE`) and from `WAITING` to `CANCELLED` (`APPOINTMENT_CANCEL`). Any other change shall be rejected (`HB001`).
* **DR-16.3 (Permission):** Check-in requires the new permission `APPOINTMENT_CHECK_IN`, granted to the Receptionist; the Administrator holds it automatically (`HA403`).
* **DR-16.4 (Audit):** A check-in shall be logged with the previous and the new status (US-03), so the time of arrival can be traced.

**Data status:** The migration was merged as V22 in `#346`, removed by `#352` and restored with the same content as V27, together with its database acceptance test (`db-tests/check_in_tests.sql`). It was merged before the backend; the check-in operation (FR-16.6, `#112`) followed in `#369`.

##### Final Iteration Changes (Product Owner decision of 23 December 2026)

- **FR-16.8 (Missed Appointment):** The frontend shall let the Receptionist and the Administrator mark a scheduled appointment as No-Show after its start time, with a confirmation. Before that time and for any other status the action shall not be offered.
- **FR-16.9 (Late Arrival):** For a No-Show appointment of the current day the frontend shall offer check-in (FR-16.1), so that a patient who comes late, or was marked by mistake, becomes Waiting.
- **FR-16.10 (Lists and Charts):** No-Show shall be shown with its own readable label in the reception list and in the physician's schedule. Lists, dashboards and exports (US-26) shall count it separately and not as scheduled, waiting or cancelled.
- **FR-16.11 (Operations):** The backend shall provide an operation that changes a `SCHEDULED` appointment to `NO_SHOW` and shall reject it with 409 before the start time or for another status. The check-in operation (FR-16.6) shall also accept a `NO_SHOW` appointment of the current day. The API contract shall list `NO_SHOW` as an appointment status.

**Verification Method:** Mark a past and a future appointment, a waiting, a completed and a cancelled one; record a late arrival and complete the examination; try to start, cancel and reschedule a missed appointment; compare the figures in the lists and charts; check access for each role and the audit entries.

##### Dependent Data Requirements (V29 — Owner: `@huseyin-tutak`)
* **DR-16.5 (No-Show Status):** An appointment shall have the additional status `NO_SHOW`. It can be set only from `SCHEDULED` and only after the start time of the appointment; otherwise it is rejected (`HB001`). It is never set automatically, because a physician may still record an examination later (FR-15.10).
* **DR-16.6 (Allowed Changes):** A `NO_SHOW` appointment can change only to `WAITING`. It cannot be cancelled or rescheduled (`HB001`), and no examination can start from it (`HB001`, `HB005`).
* **DR-16.7 (Permission and Audit):** Both changes require `APPOINTMENT_CHECK_IN` (Receptionist and Administrator, `HA403`) and shall be logged with the previous and the new status (US-03).

**Data status:** V29 is verified by `db-tests/no_show_tests.sql`. The operation (FR-16.11) followed in `#369`.

**Integration status:** Check-in, No-Show, late arrival and the start of the examination from Waiting work in the integrated application. The cancellation of a waiting appointment (FR-16.4) was corrected in `#373` and `#376`. QA acceptance (`#115`) remains open.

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
* **DR-17.2.7 (Demonstration Data):** Medical histories, allergies, medications and reports for demonstrations come from synthetic local seed data; migrations contain none. About one patient in five has no medical record, so the unknown state (DR-17.2.1) can also be shown. Records that were entered in the application are not changed. The same applies to US-17.3.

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

##### Final Iteration Changes (Product Owner decision of 22 December 2026, `#324`)
- **FR-17.3.11 (Reports by the Administrator):** The Administrator shall also be able to create medical reports, with or without a PDF attachment. The report shows the Administrator as its author; nobody can save a report in the name of another staff member (DR-17.3.3). Other roles without `CLINICAL_RECORD_EDIT` are still rejected. The examination note remains with the assigned physician (US-17.1).

**Integration status:** The form and the database (V9) allowed this from the start; the backend accepts the Administrator since `#373`. The author is always the signed-in staff member and is never taken from the request.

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

##### Final Iteration Changes (`#234` — Product Owner decisions of 15 December 2026)
- **FR-18.10 (Visit Date):** The history shall show the appointment's start time as the visit date, not the time the examination was entered in the system (decision 3, `#304`).

### 3.6 Epic EP-06: Laboratory Management (LIS) — Final

#### US-19: Request Laboratory Tests (`#144`)

##### Frontend Requirements (`#149` — Owner: `@ardaservetusta-lang`)

- **FR-19.1 (Examination Context):** The frontend shall offer laboratory requests only within an examination that is in progress and assigned to the signed-in physician.
- **FR-19.2 (Test Catalog):** The frontend shall let the physician select tests from the approved test catalog provided by the backend. Free-text test names shall not be accepted.
- **FR-19.3 (Request Status):** The frontend shall show each new request with the status Requested.
- **FR-19.4 (Duplicate Request):** The frontend shall show an appropriate message when the same test is already pending in the examination.
- **FR-19.5 (Submission Feedback):** The frontend shall display loading, success and error states and prevent duplicate submissions while a request is pending.

**Verification Method:** Test catalog selection, requests during an examination in progress, rejection for scheduled, completed and cancelled appointments, requests by another physician, duplicate pending tests, the Requested status and unauthorized roles.

**Integration status:** The backend provides the test catalog, new requests and the requests of an examination (`GET /lab-tests`, `POST` and `GET /lab-orders`; `#369`), and the request form in the examination uses them. QA acceptance (`#150`) remains open.

##### Dependent Data Requirements (`#146` — Owner: `@huseyin-tutak`)
* **DR-19.1 (Test Catalog):** Tests shall come from an approved catalog of 16 tests (V16). Each test has a code, a Turkish and an English name, a unit and a reference range whose lower limit is below its upper limit. The application only reads the catalog; it changes only through a new migration.
* **DR-19.2 (Request Link):** A request shall belong to one examination (encounter) and to the same patient, and shall name one catalog test. A request cannot move to another examination, patient or test (`HC001`).
* **DR-19.3 (Examination in Progress):** A request can be created only while the appointment and its encounter are `IN_EXAMINATION` (`HB005`), and only by the examination's own physician (`HC002`) holding `LAB_REQUEST_CREATE` (`HA403`).
* **DR-19.4 (Initial Status):** A new request shall have the status `REQUESTED` and no result (`HB007`). The same test cannot be pending twice in one examination (409 `CONFLICT`).
* **DR-19.5 (Deletion and Audit):** Requests are deleted only together with their patient, by an administrator, with a recorded reason (US-03). Requests and results shall be audited with the changed field names and the patient identifier only (DR-17.1.6); result values and notes are not copied into the audit log.
* **DR-19.6 (Demonstration Data):** Laboratory requests and results for demonstrations come from synthetic local seed data; migrations contain only the test catalog. The seed gives the demonstration physician one examination in progress with pending requests, and earlier examinations with low, normal and high results.

#### US-20: Enter Laboratory Results (`#151`)

##### Frontend Requirements (`#155` — Owner: `@ardaservetusta-lang`)

- **FR-20.1 (Pending Requests):** The frontend shall list pending laboratory requests with the patient name, test name and request time, oldest first.
- **FR-20.2 (Result Entry):** The frontend shall let the lab technician enter a numeric result and an optional note for a pending request, showing the test's unit and reference range.
- **FR-20.3 (Status Update):** After the result has been saved, the frontend shall show the request as Completed and remove it from the pending list.
- **FR-20.4 (Out-of-Range Flag):** The frontend shall show the flag returned by the backend (Low, Normal or High) without relying on color alone.
- **FR-20.5 (Error Handling):** The frontend shall show an appropriate message when a result has already been entered, a value is missing or invalid, or the request fails, without reporting false success.

**Verification Method:** Test the pending list with patient and test names, result entry, the Completed status, Low, Normal and High flags including values equal to a range limit, repeated entry, missing and invalid values and unauthorized roles.

**Integration status:** The backend provides the pending requests and the result entry (`GET /lab-orders/pending`, `POST /lab-orders/{orderId}/results`; `#369`), and the worklist uses them. QA acceptance (`#156`) remains open.

##### Dependent Data Requirements (`#146`, V16 — Owner: `@huseyin-tutak`)
* **DR-20.1 (Access):** Viewing pending requests with patient and test names requires `LAB_WORKLIST_VIEW`, and entering results requires `LAB_RESULT_ENTER`. Both are held by Lab Technician and Administrator. Other roles shall be rejected (`HA403`).
* **DR-20.2 (Result Entry):** A result can be entered only once, for a `REQUESTED` request (`HB007`); entering it sets the status to `COMPLETED`. A result may be entered after the examination has been completed.
* **DR-20.3 (Result Value):** The result value is required (`HV001`) and shall be a number from 0 to below 1,000,000 with at most four decimal places. An optional note may have up to 500 characters.
* **DR-20.4 (Flag):** When the result is entered, the database shall copy the unit and reference range from the catalog and set the flag: `LOW` below the lower limit, `HIGH` above the upper limit, otherwise `NORMAL`. A value equal to a limit is `NORMAL`. Values sent by the client for these fields are ignored.
* **DR-20.5 (Recorded By):** The result time and the staff member who entered the result shall be recorded from the signed-in account. A saved result cannot be changed (`HB007`).

#### US-21: View Laboratory Results (`#158`)

##### Frontend Requirements (`#161` — Owner: `@ardaservetusta-lang`)

- **FR-21.1 (Examination Grouping):** The frontend shall show laboratory requests and results under the related examination.
- **FR-21.2 (Result Information):** The frontend shall show the test name, result value, unit, reference range, flag and result time of each completed request.
- **FR-21.3 (Pending Requests):** The frontend shall show requests without a result as Requested.
- **FR-21.4 (Flag Presentation):** The frontend shall distinguish Low and High results from Normal results without relying on color alone.
- **FR-21.5 (Access Restrictions):** The frontend shall show laboratory results only to authorized roles.

**Verification Method:** Test results under the related examination, reference ranges and flags, pending requests, results entered after completion and unauthorized roles.

**Integration status:** The examination shows its requests with result, unit, reference range and flag from the backend (`#369`). QA acceptance (`#162`) remains open.

##### Dependent Data Requirements (`#146`, V16 — Owner: `@huseyin-tutak`)
* **DR-21.1 (Access):** Reading laboratory requests and results requires `LAB_RESULT_VIEW`, held by Physician and Administrator. Other roles shall be rejected (403).
* **DR-21.2 (Stored Range):** A result shall keep the unit and reference range that applied when it was entered, so a later catalog change does not alter earlier results.
* **DR-21.3 (Retrieval):** Requests shall be retrievable per examination and per patient in request order through indexes on the examination and on the patient.

### 3.7 Epic EP-07: Inpatient & Bed Management — Final

#### US-22: View Bed Occupancy (`#164`)

##### Frontend Requirements (`#170` — Owner: `@ardaservetusta-lang`)

- **FR-22.1 (Beds by Ward):** The frontend shall list beds by ward with their status: Available, Occupied, Cleaning or Out of Service (from V19, DR-24.2). The reason of an out-of-service bed shall be shown.
- **FR-22.2 (Ward Counts):** The frontend shall show the number of beds in each status for each ward.
- **FR-22.3 (Status Actions):** The occupancy screen shall offer bed status actions only to roles allowed to change bed status (US-24); for other roles it is read-only. A bed becomes or stops being occupied only through admission and discharge (US-23).
- **FR-22.4 (Access Restrictions):** The frontend shall show the screen only to roles holding `WARD_OCCUPANCY_VIEW`.
- **FR-22.5 (Feedback):** The frontend shall display loading, empty and error states and shall not rely on color alone to show bed status.

**Verification Method:** Test beds listed by ward, available and occupied counts, a ward without beds, access for Administrator, Physician, Nurse and Receptionist, and rejection of other roles.

##### Dependent Data Requirements (`#166` — Owner: `@huseyin-tutak`)
* **DR-22.1 (Wards and Beds):** A ward shall have a unique name of 1 to 120 characters and an in-use flag. A bed shall belong to one ward, have a label of 1 to 40 characters that is unique within its ward, and an occupied flag (V15). From V19 a bed also has a status (DR-24.2).
* **DR-22.2 (Access):** Viewing wards and bed occupancy requires `WARD_OCCUPANCY_VIEW`, held by Administrator, Physician, Nurse and Receptionist (Product Owner decision of 15 December 2026, V17). Other roles shall be rejected (403).
* **DR-22.3 (Occupancy Source):** The application shall not change the occupied flag directly (`HB010` from V19). From V18 it follows the open admissions (DR-23.4); from V19 it always equals the status Occupied (DR-24.2).
* **DR-22.4 (Demonstration Data):** Wards and beds for demonstrations come from synthetic local seed data; migrations contain no ward or bed rows. The seeded admissions have a reason and a responsible physician, the discharged ones also a summary (V31), and the seeded out-of-service bed has a maintenance plan (V30).

#### US-23: Admit and Discharge Patient (`#173`)

Moved from Won't (this term) into the Final iteration as a Could item by Product Owner decision of 15 December 2026. Depends on US-22.

##### Frontend Requirements (`#300` — Owner: `@ardaservetusta-lang`)

- **FR-23.1 (Admission):** The frontend shall let a Physician, Nurse or Administrator admit a registered patient to an available bed (Nurse: Product Owner decision of 18 December 2026).
- **FR-23.2 (Available Beds):** The frontend shall offer only beds with the status Available, in wards that are in use.
- **FR-23.3 (Discharge):** The frontend shall let a Physician, Nurse or Administrator discharge an admitted patient after confirmation and shall show the discharge date.
- **FR-23.4 (Read-Only Access):** The frontend shall show admissions to the Receptionist without admit or discharge actions.
- **FR-23.5 (Occupancy Refresh):** After an admission or discharge, the frontend shall show the new bed status (US-22); after a discharge the bed shows Cleaning.
- **FR-23.6 (Error Handling):** The frontend shall show appropriate messages when the bed has just been taken, the patient is already admitted or the admission has already been closed, without reporting false success.

**Verification Method:** Test admission to an available bed, occupied beds and beds in wards not in use, a patient who is already admitted, discharge and the bed left for cleaning, repeated discharge, audit entries, and access for each role.

##### Dependent Data Requirements (`#298`, V18 — Owner: `@huseyin-tutak`)
* **DR-23.1 (Admission Record):** An admission shall link one registered patient to one bed (both required, `HV001`) and record the admission time and the admitting staff member. A discharge records the discharge time and the discharging staff member; the discharge time cannot be before the admission time. Times and staff members are taken from the signed-in account, not from client values.
* **DR-23.2 (Available Bed):** A patient can be admitted only to a bed whose status is Available (from V19; not occupied in V18) and whose ward is in use (409 `BED_NOT_AVAILABLE`, `HB008`). A bed shall have at most one open admission, also when two requests arrive at the same time.
* **DR-23.3 (One Open Admission):** A patient shall have at most one open admission (409 `ADMISSION_STATE_CONFLICT`, `HB009`). A discharged admission cannot change or be discharged again (`HB009`). The patient, bed and admission time of an admission cannot change (`HC001`).
* **DR-23.4 (Bed Occupancy):** Admission shall mark the bed Occupied and discharge shall free it in the same transaction, so US-22 shows the current state. From V19 a freed bed gets the status Cleaning and can take the next patient after it is marked Available (DR-24.4). Deleting a patient with an open admission also leaves the bed for cleaning.
* **DR-23.5 (Permissions):** Admitting and discharging require `ADMISSION_MANAGE` (Physician, Nurse and Administrator; Nurse from V19, Product Owner decision of 18 December 2026). Viewing admissions requires `ADMISSION_VIEW` (Physician, Nurse, Receptionist and Administrator). Other roles shall be rejected (`HA403`). Product Owner decision of 15 December 2026.
* **DR-23.6 (Deletion and Audit):** Admissions are deleted only together with their patient, by an administrator, with a recorded reason (US-03). Admission and discharge shall be audited with the changed field names and the patient identifier only (DR-17.1.6).

##### Final Iteration Changes (Product Owner decision of 23 December 2026)

- **FR-23.7 (Admission Details):** The admission form shall ask for the reason of the admission and for the responsible physician. Both are required for a new admission.
- **FR-23.8 (During the Stay):** The list of admitted patients shall show the responsible physician. A Physician, Nurse or Administrator shall be able to correct the reason and to hand the patient over to another physician while the patient is admitted.
- **FR-23.9 (Discharge Summary):** The discharge form shall require a summary. After the discharge the reason and the summary are read-only.
- **FR-23.10 (Operations):** The backend shall accept `reason` and `responsiblePhysicianId` for an admission, provide an operation to change both during the stay, and accept `dischargeSummary` for a discharge. Missing or invalid values shall be rejected with 400. The API requires them since `#369`, in which the screens send them.
- **FR-23.11 (Protection of Clinical Text):** The reason and the summary shall be returned only to accounts with `ADMISSION_MANAGE`. The Receptionist sees the patient, the bed, the dates and the responsible physician, but not these texts.

**Verification Method:** Admit with and without a reason and a physician; choose a nurse and a deactivated physician; hand the patient over; discharge with and without a summary; try to change a closed admission; open an admission from before V31; read an admission as Receptionist; check the audit entries.

##### Dependent Data Requirements (V31 — Owner: `@huseyin-tutak`)
* **DR-23.7 (Admission Reason):** An admission can have a reason of up to 1000 characters (`HV001`). The column is optional in the database, because earlier admissions have none.
* **DR-23.8 (Responsible Physician):** The responsible physician shall be a staff member of the physician category (Physician or Doctor) whose account is not deactivated (`HV001`). Reason and physician can change while the patient is admitted, with `ADMISSION_MANAGE` (`HA403`). An admission keeps its physician when the account is deactivated later.
* **DR-23.9 (Discharge Summary):** A summary of up to 4000 characters is written only together with the discharge (`HB009`). After the discharge the reason, the physician and the summary cannot change (`HB009`).
* **DR-23.10 (Audit and Staff Records):** The audit log shall contain the names of the changed fields, never the texts (DR-23.6). A staff member who is the responsible physician of an admission cannot be deleted (`23503`).

**Data status:** V31 is verified by `db-tests/admission_details_tests.sql`. Existing admissions stay unchanged. The operations and the screens are merged (`#369`, `#370`); QA acceptance (`#301`) remains open.


#### US-24: Manage Wards, Beds and Bed Status (`#313`)

Added to the Final iteration as a Could item by Product Owner decision of 18 December 2026. Depends on US-22 and changes US-23.

**User Story:** As an administrator or nurse, I want to manage wards, beds and bed status so that the occupancy screen shows which beds can take a patient.

##### Frontend Requirements (`#316` — Owner: `@ardaservetusta-lang`)

- **FR-24.1 (Ward and Bed Administration):** The frontend shall let the Administrator add, rename, close and reopen wards, and add, rename, move and remove beds.
- **FR-24.2 (Bed Status):** The frontend shall let the Administrator and the Nurse set a bed to Available, Cleaning or Out of Service. Out of Service requires a reason.
- **FR-24.3 (Cleaning Worklist):** The frontend shall show Cleaning Staff the beds waiting for cleaning and let them mark a cleaned bed Available.
- **FR-24.4 (Feedback):** The frontend shall show clear messages when a bed with a patient cannot be changed, moved or removed, when a ward with patients cannot be closed and when the reason is missing.

**Verification Method:** Test each action for Administrator, Nurse, Cleaning Staff and a role without access; the reason rule; beds with and without a patient; the full cycle of admission, discharge, cleaning and next admission; and the audit entries.

##### Dependent Data Requirements (`#314`, V19 — Owner: `@huseyin-tutak`)
* **DR-24.1 (Wards and Beds):** Adding, renaming and closing wards and adding, renaming, moving and removing beds require `WARD_MANAGE` (Administrator). A new bed starts Available or Out of Service. A bed with an admitted patient cannot move to another ward or be removed, and a ward with an admitted patient cannot be closed (409 `BED_STATUS_CONFLICT`, `HB010`). A bed that appears in past admissions cannot be removed (409 `BED_HAS_HISTORY`); it is set Out of Service instead.
* **DR-24.2 (Bed Status):** A bed has one of four statuses: Available, Occupied, Cleaning or Out of Service. Occupied is set only by admission and ended only by discharge (DR-23.4); no role can set or end it by hand (`HB010`). The time and the staff member of the last status change are recorded.
* **DR-24.3 (Out-of-Service Reason):** Out of Service requires a reason of up to 500 characters (`HV001`). When the bed leaves Out of Service the reason is cleared; the audit log keeps it.
* **DR-24.4 (Status Permissions):** Changing bed status requires `BED_STATUS_MANAGE` (Administrator and Nurse). Marking a bed in Cleaning as Available is also allowed with `BED_CLEANING_COMPLETE` (Administrator and Cleaning Staff); Cleaning Staff can make no other change (`HA403`).
* **DR-24.5 (Earlier Data):** A bed marked occupied without an open admission (data from before V18) can be corrected by the Administrator or the Nurse.
* **DR-24.6 (Audit):** Changes to wards and beds shall be audited (US-03), with the status before and after and the reason.

##### Final Iteration Changes (Product Owner decision of 23 December 2026)

- **FR-24.5 (Maintenance Plan):** When a bed is set to Out of Service, the frontend shall also offer a responsible person and an expected end date. Both are optional and can be added or changed later.
- **FR-24.6 (Maintenance Worklist):** The frontend shall show the Administrator and the Nurse the out-of-service beds with ward, reason, start, responsible person and expected end date. The earliest end date comes first and beds without a date come last. A bed whose end date has passed is marked as overdue, not by color alone.
- **FR-24.7 (End of the Work):** From the worklist, the Administrator and the Nurse shall be able to finish the work and set the bed to Available or Cleaning.
- **FR-24.8 (Operations):** The bed status operation shall accept the optional fields `maintenanceResponsibleId` and `maintenanceDueOn` and keep the plan when they are not sent. The backend shall provide the worklist and, for the selection, the names and roles of the staff members who can be responsible. All three require `BED_STATUS_MANAGE`.

**Verification Method:** Plan the maintenance of a bed with and without a person and a date; enter a past date and a deactivated staff member; change only the reason; let the end date pass; finish the work to Available and to Cleaning; check the order of the worklist, access for each role and the audit entries.

##### Dependent Data Requirements (V30 — Owner: `@huseyin-tutak`)
* **DR-24.7 (Maintenance Plan):** An out-of-service bed can have a responsible staff member and an expected end date; both are optional. Changing them requires `BED_STATUS_MANAGE` (`HA403`). A bed with another status cannot have a plan (`HB010`).
* **DR-24.8 (Validation):** The account of the responsible person shall not be deactivated, and an end date that is entered shall not be before the current day in hospital time (`HV001`). An end date that passes later stays stored, and the bed can still be changed.
* **DR-24.9 (End of the Work):** When the bed leaves Out of Service, the plan is cleared together with the reason (DR-24.3), and the time of the last maintenance is stored. If the staff record is deleted, the bed stays out of service without a responsible person.
* **DR-24.10 (Audit):** The plan shall be audited with the values before and after, like the bed status (DR-24.6).

**Data status:** V30 is verified by `db-tests/bed_maintenance_tests.sql`. Existing beds stay unchanged and have no plan. The operations and the screens are merged (`#369`, `#370`); QA acceptance (`#317`) remains open.

### 3.8 Epic EP-03: Doctor Working Hours and Physician Shifts — Final

#### US-10: Define Doctor Working Hours (`#192`)

Planned for the Final iteration (Could). Complemented by US-25 for duty that does not repeat every week.

**User Story:** As an administrator, I want to define each doctor's working hours so that appointment slots reflect real availability.

##### Frontend Requirements (`#198` — Owner: `@ardaservetusta-lang`)

- **FR-10.1 (Access):** The frontend shall offer the management of working hours only to the Administrator.
- **FR-10.2 (Weekly Schedule):** The Administrator shall be able to select a physician or doctor and see their saved hours for each day from Monday to Sunday.
- **FR-10.3 (Time Ranges):** The Administrator shall be able to add, change and remove time ranges for each day in quarter-hour steps. A day can have several ranges, for example before and after lunch; a day without a range is not a working day.
- **FR-10.4 (Validation):** The frontend shall show a clear message when an end time is not after the start time or when ranges of the same day overlap. Ranges that only touch are allowed.
- **FR-10.5 (Saving):** The whole week shall be saved at once, with a confirmation message after success. Unsaved changes shall not be lost without a warning.
- **FR-10.6 (Booking):** Appointment booking shall offer slots according to the saved hours (US-11).
- **FR-10.7 (Simultaneous Changes):** When another administrator has changed the hours of the same physician since they were opened, the save shall be rejected (409 `CONCURRENT_UPDATE`) and nothing is overwritten. The frontend shall say so, keep the unsaved changes and offer to load the latest hours with or without them. Added after integration check 5 in `#236` (`#192`).

**Verification Method:** Test one and several ranges per day, touching and overlapping ranges, times outside the quarter-hour steps, an empty week, the free slots before and after a change, an existing appointment outside the new hours, unsaved changes, two administrators who change the same week, access for each role and the audit entries.

**Integration status:** The backend reads and replaces a weekly schedule (`GET` and `PUT /staff/{staffMemberId}/working-hours`), the screen uses both operations, and the API contract describes them since revision 1.8 (`getWorkingHours`, `replaceWorkingHours`; `#195`). FR-10.7 was added in `#373`. QA acceptance (`#199`) remains open.

##### Dependent Data Requirements (`#194`, V6 and V14 — Owner: `@huseyin-tutak`)
* **DR-10.1 (Weekly Hours):** Working hours shall be stored per physician as ranges with an ISO weekday (1 = Monday to 7 = Sunday), a start time and an end time in quarter-hour steps. The end shall be after the start.
* **DR-10.2 (No Overlap):** Ranges of the same physician on the same weekday shall not overlap, also when two changes arrive at the same time (400 `WORKING_HOURS_OVERLAP`, `HB006`).
* **DR-10.3 (Permission and Audit):** Changing working hours requires `DEPARTMENT_MANAGE` (Administrator). Every added or removed range shall be audited with its values (US-03).
* **DR-10.4 (Seeded Hours):** Until an administrator sets them, the demonstration physicians have seeded hours: Monday to Friday 09:00–12:00 and 13:00–17:00. The doctors of the emergency department (Acil Tıp) have the same hours on every day of the week. The seed fills in only physicians without any hours, so it does not overwrite changed hours. The seeded appointments also cover Saturday and Sunday, for the physicians who work on these days, so a demonstration on a weekend shows appointments of the same day.
* **DR-10.5 (Effect on Appointments):** New and moved appointments shall follow the changed hours (DR-11.5). Existing appointments stay unchanged, also when they are outside the new hours. A physician without working hours and without shifts (US-25) has no bookable slots.

#### US-25: Physician Shifts and On-Call Duty (`#318`)

Added to the Final iteration as a Could item by Product Owner decision of 18 December 2026. Complements US-10.

**User Story:** As an administrator, I want to record physician shifts and on-call duties as continuous periods so that duty over several days needs no entry per day and appointments follow it.

##### Frontend Requirements (`#321` — Owner: `@ardaservetusta-lang`)

- **FR-25.1 (Shift Entry):** The frontend shall let the Administrator enter a shift with the physician, the shift type (On-call, Day or Night), the start date and time, and either the end date and time or a duration in hours. No entry per weekday is needed.
- **FR-25.2 (Shift List):** The frontend shall list a physician's shifts with start, end and duration, including shifts that cross midnight or last several days.
- **FR-25.3 (Feedback):** The frontend shall show clear messages when the end is not after the start and when the shift overlaps another shift of the same physician.
- **FR-25.4 (Free Slots):** Appointment booking shall offer free slots within the weekly working hours and within shifts.

**Verification Method:** Test a night shift across midnight, a 48-hour and a 72-hour duty as one record, an end before the start, overlapping and back-to-back shifts, bookings inside and outside a shift, access for each role and the audit entries.

##### Dependent Data Requirements (`#319`, V20 — Owner: `@huseyin-tutak`)
* **DR-25.1 (Shift Record):** A shift is one record with the physician, the type (`ON_CALL`, `DAY` or `NIGHT`), the start and end date and time in quarter-hour steps and an optional note of up to 500 characters. It may cross midnight and last several days, with no upper limit. The database computes the duration in hours.
* **DR-25.2 (Validation):** The end shall be after the start (`HV001`, `END_BEFORE_START`). Shifts of the same physician shall not overlap, also when two requests arrive at the same time (400 `SHIFT_OVERLAP`, `HB011`); back-to-back shifts are allowed. Only physician staff can have shifts (`HB012`).
* **DR-25.3 (Appointments and Availability):** An appointment slot is bookable when it lies completely inside the weekly working hours (DR-11.5) or completely inside one shift; otherwise `HB004`. The database function `physician_available_periods(physician, from, to)` returns the merged available periods of a time window for the free-slot list.
* **DR-25.4 (Permissions and Audit):** Managing shifts requires `DEPARTMENT_MANAGE` (Administrator), like working hours. Changes shall be audited (US-03).
* **DR-25.5 (Weekly Pattern):** The weekly working hours (US-10) remain the regular pattern. Shifts are managed separately and do not change them.

### 3.9 Dashboards and Interface — Final

#### US-26: Dashboards, Interface Language and Ward Floor Plan (`#339`)

Added to the Final iteration as a Could item by Product Owner decision of 21 December 2026.

**Product Owner decision of 22 December 2026 (`#235`):** Two versions of this story existed. `#352`, merged on 22 December 2026, stays as the base. Seven parts of `#340` are added to it: the Turkish/English interface, the interactive weekly working hours, the weekly shift timeline, the booking load and the appointment comparison, the audit activity of the last 24 hours, walls and doors in the floor plan, and the regression and end-to-end tests. The laboratory screens come first. Each part gets its own small pull request from the current `develop`; `#340` itself is not merged.

**User Story:** As a staff member, I want charts of the data I work with, the interface in Turkish or English and a floor plan of the hospital so that I can understand the current situation quickly.

##### Frontend Requirements (`#352` and `#340` — Owner: `@ardaservetusta-lang`)

- **FR-26.1 (Role Dashboards):** The home screen shall show figures, charts and alerts for a chosen period that fit the permissions of the signed-in user: patients, appointments (a physician sees only the own ones), admissions, beds, staff and laboratory requests. From `#340`, the Administrator also sees the audit events of the last 24 hours by time and result.
- **FR-26.2 (Booking Load and Comparison, from `#340`):** The Administrator shall see for each doctor of a department how many slots of the next seven days are booked. The Administrator and the Receptionist shall be able to compare the appointments of up to five doctors on one day by doctor, department and status.
- **FR-26.3 (Real Data Only):** Charts shall use only data that the API returns for the permissions of the signed-in user. When the API does not provide a figure, the screen shall say so and shall not show an invented value.
- **FR-26.4 (Interface Language, from `#340`):** The user shall be able to switch the interface between Turkish and English at any time, on every screen including the floor plan editor and the messages about permissions. Dates and calendars follow the language, and the browser remembers the choice.
- **FR-26.5 (Hospital Floor Plan):** The user shall see the floors of the hospital with wards, rooms and other spaces and with each bed in its current status. Every user sees the same saved plan. Only staff members with `WARD_MANAGE` (Administrator) can add, rename and order buildings and floors and edit a plan; for others the plan is read-only.
- **FR-26.6 (Readable Charts):** Every chart shall show its labels and values as text and shall not rely on color alone.
- **FR-26.7 (Interactive Weekly Hours, from `#340`):** The working-hours screen (US-10) shall show the week as a grid in which the Administrator can add, move, lengthen and shorten time ranges by dragging, in quarter-hour steps. The same changes are possible with the keyboard and with time fields. FR-10.1 to FR-10.6 stay valid.
- **FR-26.8 (Weekly Shift Timeline, from `#340`):** The shift screen (US-25) shall show the shifts of all physicians in one week on a timeline, with a way to the previous and the next week. Selecting a shift opens it for editing.
- **FR-26.9 (Walls and Doors, from `#340`):** The floor plan editor shall let the Administrator draw walls and place doors independently of rooms. They are saved with the plan, so every user sees them (DR-26.4).
- **FR-26.10 (No Loss of Existing Functions):** Adding the parts of `#340` shall keep the functions of `develop`: the charts, exports and floor plan of `#352` and the menus that follow the current permissions (FR-02.11). Where both versions show the same figure, one chart is kept. The tests of `#340` are adapted and pass together with the existing tests.

**Verification Method:** Compare the figures with the lists of the same data for each role; test a role without permission, a failed request, a day without records, both languages on every screen, a time range changed by dragging and by keyboard, and a floor plan with a wall and a door that is saved on one computer and opened on another. Two administrators edit the same floor; the second save is refused. Run the unit and end-to-end tests.

##### Dependent Data Requirements (V22 to V26 in `#352`; V28 — Owner: `@huseyin-tutak`)
* **DR-26.1 (Buildings and Floors, V22 and V26):** A floor belongs to one building. Building names are unique without regard to case, and a level exists once per building. A building with floors (409 `BUILDING_NOT_EMPTY`) and a floor with elements (409 `FLOOR_NOT_EMPTY`) cannot be deleted.
* **DR-26.2 (Floor Plan, V22 and V26):** A plan consists of zones, rooms, other spaces and beds. A room and a bed appear at most once in the whole plan, and a bed can only stand in a room of its own ward (409 `MAP_PLACEMENT_CONFLICT`, `HB013`). The plan never stores a bed status; it always comes from the bed (DR-24.2). Changes require `WARD_MANAGE`, and a save based on an older version is rejected (409 `CONCURRENT_UPDATE`).
* **DR-26.3 (Specialty, Audit Search and Figures, V23 to V25):** A staff member may have a specialty of up to 100 characters, separate from the department. The audit log can also be searched by role, module, record type, result and keyword and exported as JSON or Excel; this requires `AUDIT_LOG_VIEW`, and reading and exporting are logged (`AUDIT_LOG_VIEWED`, `AUDIT_LOG_EXPORTED`). For patient and clinical records and personal contact data only the name of a changed field is shown, not its values. V25 only adds indexes for the figures over a period.
* **DR-26.4 (Walls and Doors, V28):** A wall or a door is a straight line between two different points of the floor grid. For a door, the points are the two ends of the opening. Walls and doors do not belong to a ward, a room or a bed, and they have no name, so no free text is stored with them. A door does not need a wall behind it. The permission and version rules of DR-26.2 apply. V28 adds both to the data model and is merged before the backend. Until the floor plan operations of the API contract accept them, no wall or door can be saved.

**Integration status:** FR-26.3, FR-26.5 and FR-26.6 and DR-26.1 to DR-26.3 are merged with `#352`, together with FR-26.1 except the audit activity. The audit activity, FR-26.2, FR-26.7 and FR-26.8 are merged with `#360`, FR-26.4 with `#363` and `#364`. FR-26.9 is open: V28 (DR-26.4) is merged with `#358`, but the API contract and the editor do not support walls and doors yet. This is a known limitation (section 1.5). The home screen now counts scheduled, waiting and No-Show appointments separately. `#339` was closed on 24 December 2026 without a separate QA issue.


## 4. Non-Functional Requirements (NFRs) & Quality Measures

The authoritative Sprint 2 quality specification is maintained in [quality-measures.md](sprint-2/quality-measures.md). Each requirement identifies a measurable target, test environment, verification method, evidence and current verification status.

| ID | Quality attribute | Measurable objective | Current verification |
|---|---|---|---|
| NFR-01 | Performance efficiency | Department/doctor reads: p95 <= 200 ms, p99 <= 500 ms under specified load | Load test pending |
| NFR-02 | Operability | Pre-cached local Docker stack operational within 60 seconds | Controlled timing test pending |
| NFR-03 | Reliability and integrity | Flyway-controlled schema, no unintended data loss on restart | Migrations verified; persistence restart test pending |
| NFR-04 | Security and privacy | Isolated database, non-root runtime, synthetic data only | Partial; frontend runtime privilege check required |
| NFR-05 | Maintainability | Required CI gates pass; target >= 50% unit line/branch coverage | CI passed; the build fails below 50% line coverage of the backend; branch and frontend coverage are not enforced |
| NFR-06 | Audit integrity and efficiency | Immutable, verifiable, compact audit storage | Data workstream measurements documented; independent verification pending |

**Evidence distinction:** Targets are specifications, not automatically achieved results. The Docker smoke test verifies start-up, schema, authentication, clinician directory and a negative gender-validation case. It is not a replacement for load tests, accessibility tests, volume-restart tests or the complete PostgreSQL integration suite.

See [Sprint 2 verification report](sprint-2/README.md).
