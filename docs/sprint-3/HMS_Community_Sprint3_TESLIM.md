# Sprint 3 | Comprehensive MVP Report

**HMS Community — Hospital Management System**  
SENG 321 / BM 321  •  Team 15  •  13 December 2026

| DOCUMENT CONTROL | VALUE |
| --- | --- |
| Delivery stage | Sprint 3 / Week 8 Minimum Viable Product (MVP) |
| Reference source | Sprint 3 tagged baseline: main @ 7483b7c; subsequent integration: develop @ 38b900d (section 12) |
| Status | Nine Sprint 3 stories on tagged main baseline and live-tested; QA/PO approval pending; subsequent work merged to develop |
| Team repository | https://github.com/HabibYazar/SoftwareEngineering321 |
| Release tag | `sprint-3` → `7483b7c`, pushed 13 December 2026 |
| Course references | Revised Sprint 1 & Sprint 2 teaching packs; project rubric v2 |

**Report intent.** This document is an as-built Sprint 3 implementation report and a cross-sprint evidence index. It uses the Sprint 1 and Sprint 2 teaching materials as structural guidance, while preserving the HMS Community domain, the approved RACI V5 and the real GitHub records. The example equipment-booking system in the teaching packs is not the project implemented here.

**Evidence distinction.** “Implemented” means integrated code exists; “verified” identifies an executed test with evidence; “accepted” requires Product Owner approval. Passing CI is not equivalent to final QA acceptance or a live clinical deployment.

## Executive Summary

Sprint 3 extends the existing staff and patient workflows into appointment booking, physician daily schedules, encounter start/completion, clinical documentation, histories, allergy alerts, medications, medical reports and previous-examination viewing. All nine approved Sprint 3 User Stories have backend, data and frontend implementations merged to main by PR #290. A documented 12 December live integration session verified all nine workflows on main commit `7483b7c` (39/39 browser checks). The subsequent integration work (`1c7ced8`, PR #292) and CI coverage enforcement (`73c0614`, PR #293) were merged into `develop` by 13 December (`38b900d`); these changes are outside the tagged Sprint 3 `main` baseline.

The sprint rubric requests a first working MVP and an automated GitHub Actions pipeline with at least 50% unit-test coverage. The three GitHub Actions CI jobs passed on main `7483b7c` and on the later integration branch. The 12 December evidence archive documents **97.27% backend JaCoCo line coverage** and **55.56% frontend Istanbul line coverage**, with separate denominators; backend measurement includes PostgreSQL integration tests, and frontend function coverage is 46.67%. These metrics substantiate coverage evidence but do **not** establish a combined unit-only percentage. A later `develop` CI workflow now enforces a minimum 50% backend JaCoCo line-coverage gate and runs frontend automated tests; the `sprint-3` tag still points to the earlier, live-verified baseline. Formal QA/PO acceptance is still pending.

---

## 1. Assignment and Cross-Sprint Alignment

| SOURCE REQUIREMENT | EVIDENCE IN HMS COMMUNITY | ASSESSMENT |
| --- | --- | --- |
| S1: proposal + license | docs/sprint-1/project-proposal.md; LICENSE (Apache-2.0) | Existing baseline; reuse, not replace |
| S1: vision and boundary | docs/sprint-1/vision-and-boundary.md; scope in this report | Aligned to on-prem, single hospital |
| S1: OpenAPI contract | api/openapi.yaml; current appointment/encounter/record operations | Current API contract available |
| S1: roles and RACI | docs/sprint-1/raci.md (V5); section 10 | Named owners preserved |
| S1: Git-Flow + initial backlog | docs/sprint-1/git-workflow.md; docs/sprint-1/backlog.md | PRs and main sync evidenced |
| S2: detailed SRS and refined backlog | docs/SRS.md revision 1.2, Sprint 3 section 2.2 | 35 SP / 9 stories |
| S2: measurable NFRs | docs/sprint-2/quality-measures.md; section 9 | Targets vs observed evidence separated |
| S2: Figma prototype + user flow | Figma design link; flow/feedback in section 8 | Sprint 3 Figma update not separately verified |
| S2: C4 and UML | docs/architecture/ and diagrams in sections 5–7 | As-built diagrams provided here |
| S3: first working MVP | main @ 7483b7c; issue #234 final live verification (12 Dec) | Nine workflows and 39/39 live browser checks passed; QA/PO acceptance pending |
| S3: GitHub Actions + >=50% coverage | Main CI #163; develop CI #49152757394; issue #234 evidence ZIP | JaCoCo backend line 97.27% and Istanbul frontend line 55.56% on tagged baseline; new develop CI enforces backend 50% line threshold |

**Consistency observation:** Some existing Sprint 2 architecture pages still describe appointments, encounters and clinical records as future modules and mention Flyway V1–V5. These remain valid historical Sprint 2 baselines, but must not be cited as current Sprint 3 as-built diagrams. Sections 5–7 below describe the Sprint 3 `main` baseline verified on 12 December; the 13 December integration branch is explicitly distinguished in sections 10 and 12.

## 2. Product Vision, Boundary and Stakeholders

**Vision.** HMS Community is a single-hospital, browser-based educational HMS prototype that gives authorized staff a consistent, auditable workflow from patient registration to booking and documenting an outpatient visit.

**In scope for Sprint 3:** Receptionist appointment booking/cancellation/rescheduling; physician schedules; examination lifecycle; clinical notes and ICD-10 diagnoses; medical history/allergies; medications and reports; previous examination history. Sprint 2 login, patient CRUD and clinician directory form dependencies for this journey.

**Deferred/out of scope:** Real national health platforms, laboratory-device integrations and clinical production deployment; laboratory order/result features belong to Final. Full inpatient admission and discharge (US-23) is outside the current-term scope.

| STAKEHOLDER | GOAL / AUTHORIZED INTERACTION |
| --- | --- |
| Receptionist | Find patient and doctor; book, cancel and reschedule appointments. |
| Physician | See own daily schedule; start/complete assigned examinations; author clinical notes; review permitted clinical history. |
| Administrator | Access features granted by the role/permission matrix, including authorized clinical history viewing. |
| Product Owner / QA | Approve measurable acceptance criteria; verify behavior against requirements. |
| Hospital operator (future) | Review deployment, privacy, backup and regulatory controls before any real use. |

---

## 3. Sprint 3 Refined Product Backlog

Source: `docs/SRS.md` §2.2 and Sprint 1 Product Backlog V3. Nine parent stories total **35 story points**: 24 Must, 11 Should. Technical sub-issues do not count additional story points.

| ID | STORY | PRIORITY | SP | PARENT ISSUE | IMPLEMENTATION |
| --- | --- | --- | --- | --- | --- |
| US-11 | Create appointment | Must | 8 | #181 | Merged to main |
| US-12 | Cancel appointment | Must | 2 | #174 | Merged to main |
| US-13 | Reschedule appointment | Should | 3 | #97 | Merged to main |
| US-14 | Physician daily schedule | Must | 3 | #101 | Merged to main |
| US-15 | Start / complete examination | Must | 3 | #106 | Merged to main |
| US-17.1 | Examination note and diagnosis | Must | 5 | #116 | Merged to main |
| US-17.2 | Medical history and allergies | Must | 3 | #123 | Merged to main |
| US-17.3 | Medication history and reports | Should | 5 | #129 | Merged to main |
| US-18 | Previous examinations | Should | 3 | #138 | Merged to main |

**Ownership:** Requirements and formal acceptance belong to the Product Owner; code delivery uses linked Backend, Frontend and Data sub-issues; QA evidence uses the linked test sub-issues. None of the nine parent stories should be described as formally accepted solely because code merged.

## 4. Sprint 3 Functional Requirements and Acceptance

The current SRS contains detailed frontend requirements (FR) and dependent data rules (DR). This report summarizes the principal observable acceptance behavior below; the source SRS retains the full text, validators and exceptional cases.

### US-11 — Create appointment

**Requirements:** FR-11.1–11.8 / DR-11.1–11.6. **Priority / effort:** Must, 8 SP. **Issue ownership:** Parent #181; backend #185; frontend #188; QA #190.

**Interface / implementation:** POST /appointments; GET /appointments/available-slots; AppointmentService / JdbcAppointmentRepository.

**Acceptance focus:** Booking, duplicate slot 409, past/invalid slot, unauthorized roles.

### US-12 — Cancel appointment

**Requirements:** FR-12.1–12.7 / DR-12.1–12.4. **Priority / effort:** Must, 2 SP. **Issue ownership:** Parent #174; backend #176; frontend #178; QA #180.

**Interface / implementation:** POST /appointments/{appointmentId}/cancel; AppointmentService / JdbcAppointmentRepository.

**Acceptance focus:** Cancellation frees slot; completed and repeated cancellation rejected.

### US-13 — Reschedule appointment

**Requirements:** FR-13.1–13.7 / DR-13.1–13.4. **Priority / effort:** Should, 3 SP. **Issue ownership:** Parent #97; backend #98; frontend #99; QA #100.

**Interface / implementation:** POST /appointments/{appointmentId}/reschedule; AppointmentService / JdbcAppointmentRepository.

**Acceptance focus:** Time-only move; conflict/status rules remain enforced.

### US-14 — Physician daily schedule

**Requirements:** FR-14.1–14.9 / DR-14.1–14.3. **Priority / effort:** Must, 3 SP. **Issue ownership:** Parent #101; backend #103; frontend #104; QA #105.

**Interface / implementation:** GET /appointments (physician schedule); AppointmentService / JdbcAppointmentRepository.

**Acceptance focus:** Only own appointments; chronological order; cancelled visible.

### US-15 — Start / complete examination

**Requirements:** FR-15.1–15.8 / DR-15.1–15.4. **Priority / effort:** Must, 3 SP. **Issue ownership:** Parent #106; backend #108; frontend #109; QA #110.

**Interface / implementation:** POST /encounters; PATCH /encounters/{encounterId}; EncounterService / JdbcEncounterRepository.

**Acceptance focus:** Assigned physician; valid transitions; atomic status and V13.

### US-17.1 — Examination note and diagnosis

**Requirements:** FR-17.1.1–17.1.9 / DR-17.1.1–17.1.6. **Priority / effort:** Must, 5 SP. **Issue ownership:** Parent #116; backend #119; frontend #120; QA #121.

**Interface / implementation:** PUT/GET /encounters/{encounterId}/clinical-note; ClinicalNoteService / JdbcClinicalNoteRepository.

**Acceptance focus:** Complaint/findings/diagnosis; ICD-10; locked after completion.

### US-17.2 — Medical history and allergies

**Requirements:** FR-17.2.1–17.2.9 / DR-17.2.1–17.2.6. **Priority / effort:** Must, 3 SP. **Issue ownership:** Parent #123; backend #126; frontend #127; QA #128.

**Interface / implementation:** medical history and allergy operations; MedicalHistoryService / JdbcMedicalHistoryRepository.

**Acceptance focus:** Drug/food/other allergies; version conflict; warning.

### US-17.3 — Medication history and reports

**Requirements:** FR-17.3.1–17.3.10 / DR-17.3.1–17.3.6. **Priority / effort:** Should, 5 SP. **Issue ownership:** Parent #129; backend #133; frontend #134; QA #136.

**Interface / implementation:** medication and medical report operations; MedicationService / MedicalReportService.

**Acceptance focus:** Dates, PDF validation, chronological report list.

### US-18 — Previous examinations

**Requirements:** FR-18.1–18.9 / DR-18.1–18.3. **Priority / effort:** Should, 3 SP. **Issue ownership:** Parent #138; backend #141; frontend #142; QA #143.

**Interface / implementation:** GET /patients/{patientId}/examinations; ExaminationHistoryService / JdbcExaminationHistoryRepository.

**Acceptance focus:** Newest first; clinician/diagnosis; only authorized viewers.

---

## 5. C4 Architecture: System, Containers and Components

**Architecture style:** An on-premise **modular monolith**. One Java/Spring Boot deployment contains independently organized application modules; one React/TypeScript web application and a PostgreSQL database support the prototype. External clinical integrations are not implemented.

**Figure 1. Sprint 3 C4 Level 1 — system context (as built).**

```mermaid
flowchart LR
  Receptionist[Receptionist] -->|patients and appointments| HMS[HMS Community]
  Physician[Physician] -->|examinations and records| HMS
  Administrator[Administrator] -->|authorized access| HMS
  HMS -.->|future only| External[National health / lab systems]
```

**Figure 2. Sprint 3 C4 Level 2 — local runtime containers and one-time setup services.**

```mermaid
flowchart LR
  Browser[Staff browser] --> Frontend[React SPA / Nginx]
  Frontend -->|REST /api/v1| Backend[Spring Boot modular monolith]
  Backend -->|JDBC| DB[(PostgreSQL 17)]
  Migrate[Flyway migrate] --> DB
  Init[db-init] --> DB
```

**Runtime boundary:** `compose.yaml` currently defines `db`, `migrate`, `db-init`, `backend` and `frontend`. The web and API use configurable loopback host ports; PostgreSQL does not expose a host port. Flyway schema migration and database-login initialization precede the backend; no production security claim is made.

**Figure 3. C4 Level 3 — Sprint 3 responsibilities inside the modular monolith.**

```mermaid
flowchart LR
  UI[React UI] --> Security[Spring Security]
  Security --> Appointment[Appointments module]
  Security --> Encounter[Outpatient encounters module]
  Security --> Records[Clinical records module]
  Appointment --> DB[(PostgreSQL)]
  Encounter --> DB
  Records --> DB
```

**Design rationale:** Shared deployment and transactions avoid distributed consistency complexity. Controller → application service → repository responsibilities keep authorization, lifecycle business rules and JDBC persistence traceable; database constraints remain the final integrity boundary for conflicting appointments and encounter completion.

---

## 6. UML Behavior and Data Model

**Figure 4. UML state model — appointment lifecycle (invalid state transitions rejected).**

```mermaid
stateDiagram-v2
 [*] --> SCHEDULED
 SCHEDULED --> IN_EXAMINATION: start by assigned physician
 IN_EXAMINATION --> COMPLETED: complete encounter (V13)
 SCHEDULED --> CANCELLED: cancel appointment
```

**Figure 5. UML sequence — examination start, clinical note, and atomic completion.**

```mermaid
sequenceDiagram
 actor Physician
 participant UI as React UI
 participant API as Spring Boot API
 participant DB as PostgreSQL
 Physician->>UI: Start examination
 UI->>API: POST /encounters
 API->>DB: Validate assignment and create encounter atomically
 DB-->>API: Committed encounter ID
 API-->>UI: 201
 Physician->>UI: Save clinical note
 UI->>API: PUT /encounters/{id}/clinical-note
 API->>DB: Persist note while in progress
 Physician->>UI: Complete examination
 UI->>API: PATCH /encounters/{id}
 API->>DB: Commit appointment and encounter as COMPLETED
 DB-->>API: OK (or 409 conflict)
```

**Figure 6. Conceptual ER view — Sprint 3 patient, appointment, encounter and records links.**

```mermaid
erDiagram
 PATIENT ||--o{ APPOINTMENT: books
 STAFF ||--o{ APPOINTMENT: assigned_to
 APPOINTMENT ||--o| ENCOUNTER: has
 ENCOUNTER ||--o| CLINICAL_NOTE: contains
 PATIENT ||--o{ MEDICATION: records
 PATIENT ||--o{ MEDICAL_REPORT: contains
 PATIENT ||--o| MEDICAL_HISTORY: has
```

**Core data rules:** 15-minute quarter-hour bookings, no double reservation for one physician/time, only scheduled bookings can be cancelled or rescheduled, one encounter per appointment, valid physician ownership and read-only notes after completion. Flyway migrations V6–V13 implement the Sprint 3 schema and later constraints. `V13` enforces appointment/encounter completion consistency at transaction commit.

---

## 7. API-First Contract and Acceptance Scenarios

The API contract is versioned in `api/openapi.yaml` and validated by GitHub Actions. The following operations are the relevant Sprint 3 resource contracts (shown without a deployment-specific prefix). Unauthorized, invalid and conflicting operations use explicit error responses rather than false success.

| HTTP OPERATION | USER STORY / PURPOSE | EXPECTED EDGE CASE |
| --- | --- | --- |
| POST /appointments | US-11 book appointment | 201 created; 409 slot conflict; 400 invalid |
| GET /appointments/available-slots | US-11 availability | Only eligible 15-minute slots |
| POST /appointments/{id}/cancel | US-12 cancel | 409 invalid state; releases slot |
| POST /appointments/{id}/reschedule | US-13 reschedule | 409 conflict; same patient and physician |
| GET /appointments | US-14 physician schedule | Role and physician-specific filtering |
| POST /encounters | US-15 start examination | Assigned physician; invalid state refused |
| PATCH /encounters/{id} | US-15 complete examination | Atomic completion; 409 HB005 conflict |
| PUT/GET /encounters/{id}/clinical-note | US-17.1 clinical note | Edit blocked after completion |
| Medical history / medication / report APIs | US-17.2 / 17.3 clinical records | Authorized access, validation and PDF rules |
| GET /patients/{patientId}/examinations | US-18 prior examinations | Physician/Admin; newest first; audit |

### Acceptance scenario A — successful booking

Given an authorized Receptionist, an existing patient and a doctor with an available future quarter-hour slot, when the Receptionist submits a booking, then exactly one SCHEDULED appointment is saved and the API returns success (201).

### Acceptance scenario B — concurrent conflict

Given two authorized requests targeting the same physician and 15-minute slot, when both attempt booking concurrently, then at most one appointment is created; the conflicting request returns HTTP 409 / SLOT_UNAVAILABLE.

### Acceptance scenario C — examination completion

Given a scheduled appointment owned by an authenticated Physician, when they start and then complete an examination, then the encounter and appointment reach consistent COMPLETED states in one transaction; invalid or conflicting transitions are rejected.

### Acceptance scenario D — authorization

Given a user without CLINICAL_RECORD_VIEW permission, when they request previous examination details, then the API denies access (403) and the UI does not expose the protected clinical record.

> Scenarios above adapt the instructor’s Sprint 2 acceptance format. These written scenarios are specifications; the separately executed 12 December live verification is documented in issue #234 and its attached evidence archive.

---

## 8. User Experience, Figma and Flow Traceability

The Sprint 2 Figma prototype remains the earlier design baseline. Sprint 3 frontend code implements the booking and physician workflows, with loading, empty, validation, permission, conflict and success feedback. PR #289 adds real API integration for encounter and historical-note screens; its 34 browser-interaction tests are simulated. A later 12 December verification on main documented 39/39 **live** browser checks against the real backend and PostgreSQL (issue #234).

| USER FLOW STEP | UI STATE / FEEDBACK | REQUIREMENT / API |
| --- | --- | --- |
| Staff sign-in | Invalid credentials; role-specific navigation | US-01; POST /auth/login |
| Select patient + physician | Empty search, validation, permissions | US-11; patient / clinician APIs |
| Choose a slot | Available-only; 409 conflict and refresh | FR-11.4, FR-11.6; /appointments |
| Manage booking | Confirm cancellation; reschedule collision | FR-12.3–12.7 / FR-13.3–13.7 |
| Physician today view | Cancelled labelled; empty schedule | FR-14.2–14.9; /appointments |
| Start examination | Ownership and 409 handling; no double submit | FR-15.2–15.8; POST /encounters |
| Save clinical note | ICD-10, save feedback, unsaved warning | FR-17.1.2–17.1.9 |
| Review allergy status | Prominent alerts; unknown vs none | FR-17.2.4–17.2.9 |
| Review past examinations | Newest first, read-only, unauthorized access | FR-18.1–18.9 |

**Figma baseline:** https://www.figma.com/design/zgMOSpFkfdUensVpfB7jgR. The linked baseline is available in Sprint 2 submission evidence; this report does not state that every new Sprint 3 screen has a separately verified, annotated Figma frame.

## 9. Non-Functional Quality and Measurability

| ID / CONCERN | TARGET / RULE | CURRENT EVIDENCE |
| --- | --- | --- |
| NFR-01 Performance | Department/clinician API: 50 virtual users, 10 rps for 60 s; p95 <= 200 ms, p99 <= 500 ms, 0% HTTP 5xx | Target specified; no controlled load result verified |
| NFR-02 Operability | Pre-cached Docker stack usable in <= 60 s under stated hardware conditions | Docker smoke tests exist; controlled warm-start target not proven |
| NFR-03 Integrity | Flyway schema, durable records, prevent duplicate seeds and unsafe migrations | V1–V13 migration and PostgreSQL persistence checks passed on main in #234 |
| NFR-04 Security | Least privilege, deny unknown roles, synthetic data, no database host port | Compose runtime login separated from migration user; role tests exist |
| NFR-05 Maintainability | All required CI checks green; >=50% unit-test coverage target | On tagged main: backend line 97.27%, frontend line 55.56%; develop CI adds backend 50% line gate |
| NFR-06 Audit | Footprint / archival targets in data quality specification | Prior data measurements reported; not independently reproduced here |

**Sprint 3-specific behavior quality:** authorization must be enforced by the backend; appointment and encounter transitions must be transactionally consistent; clinical text should not be copied into audit-change values. These are specified and reflected in Sprint 3 data rules and service design. Full independent security and clinical workflow acceptance remain separate tasks.

---

## 10. Automated CI, Coverage and Evidence

| EVIDENCE | REPORTED OR VERIFIED OUTCOME |
| --- | --- |
| Integrated Sprint 3 main | `7483b7c` (PR #290 merged 12 Dec); last full live verification on this commit |
| GitHub Actions | Main run #163 successful; later develop run #49152757394 successful with coverage gate and frontend tests |
| Backend checks | Tagged main uses `mvn clean verify`; develop additionally enforces >=50% JaCoCo line coverage (local Maven: 671 tests, 0 failures, 138 skipped, coverage gate passed) |
| Frontend checks | Tagged main runs `npm run build`; develop CI additionally runs `npm test` (local updated branch: 193/193 passed) |
| Frontend tests | 178/178 automated tests passed in final 12 Dec live evidence; PR #289 also reported 34 simulated browser checks |
| Backend and SQL | 849/849 backend tests (including 328 PostgreSQL integration tests); 164/164 SQL acceptance checks in 12 Dec evidence |
| Live integration #234 | 39/39 live browser checks passed; all nine Sprint 3 flows exercised with backend/PostgreSQL; 14 screenshots in evidence archive |
| Coverage evidence | JaCoCo backend line 97.27% (branch 87.15%); Istanbul frontend line 55.56% (functions 46.67%); metrics separate |

**Coverage interpretation.** The final 12 December main-branch verification reports backend JaCoCo: lines **97.27%**, instructions 97.50%, branches 87.15%, methods 98.54%; frontend Istanbul: statements 53.36%, lines **55.56%**, branches 51.01%, functions **46.67%**. The detailed reports are in the linked evidence ZIP. Both line-coverage figures exceed 50%, but they are **separate** calculations; backend coverage includes integration tests, and the frontend function metric is below 50%. Therefore do not claim one combined, exclusively unit-test coverage result. A subsequent `develop` workflow enforces a backend JaCoCo >=50% line-coverage threshold, but not a frontend coverage threshold. The archived coverage percentages are for `main @ 7483b7c`, not a newly rerun percentage for the later integrations.

**Test and CI distinction.** The tagged Sprint 3 baseline workflow executes `mvn clean verify`, frontend `npm run build`, and OpenAPI validation; the updated `develop` workflow also runs frontend `npm test` and checks >=50% backend JaCoCo line coverage. It does not run the full local PostgreSQL suite or enforce a frontend coverage gate. The 12 December integration results are **contributor-executed, archived evidence** with sanitized logs and reports, not automatically reproduced by CI. One specific HB005 atomic-rollback test remains unverified in issue #108.

## 11. Team Roles and Contribution Traceability

| PERSON / ROLE | ACCOUNTABILITY AND TRACEABLE SPRINT 3 WORK |
| --- | --- |
| Habib Yazar — Technical Lead | Backend and architecture ownership; Sprint 3 foundational APIs PR #271; reviewed integrations and main PR #290. |
| Hüseyin Tutak — Product Owner | SRS revision, acceptance criteria, backlog and data migrations V6–V13; PR #284 and related data PRs. |
| Ali Ardıl Erkol — Scrum Master | Issue tracking and integration checks #233 and #234; earlier main synchronization PR #286. |
| Yusuf Arda Şanlı — QA Engineer | Quality assurance and testing of the product. Requirements validation & verification in all sprint-2 and sprint-3 tagged issues as the QA assigned sub-issue.|
| Yılmaz Şanlı — DevOps / backend contributor | Examination lifecycle and clinical history API work in merged PR #288. dockerized full-stack testing configuration and CI integration with it in pr #296|
| Arda Servet Usta — Implementation engineer | Sprint 3 frontend workflows PR #272; final live-API connections and UI improvements PR #289. |

Ownership above follows the approved RACI V5: PO A/R for requirements and acceptance; ARCH A/R for architecture/backend; QA A/R for testing; DevOps A/R for CI/containerization; IMPL A/R for frontend; Scrum Master A/R for tracking. Contributions are based on GitHub records, not attendance or inferred effort.

---

## 12. Traceability, Release and Submission Index

| STORY | SRS REQUIREMENT | IMPLEMENTATION | TEST / QA |
| --- | --- | --- | --- |
| US-11 | FR-11.1–11.8; DR-11.1–11.6 | AppointmentService | #190; integration #234 |
| US-12 | FR-12.1–12.7; DR-12.1–12.4 | AppointmentService | #180; integration #234 |
| US-13 | FR-13.1–13.7; DR-13.1–13.4 | AppointmentService | #100; integration #234 |
| US-14 | FR-14.1–14.9; DR-14.1–14.3 | AppointmentService | #105; integration #234 |
| US-15 | FR-15.1–15.8; DR-15.1–15.4 | EncounterService | #110; integration #234 |
| US-17.1 | FR-17.1.1–17.1.9; DR-17.1.1–17.1.6 | ClinicalNoteService | #121; integration #234 |
| US-17.2 | FR-17.2.1–17.2.9; DR-17.2.1–17.2.6 | MedicalHistoryService | #128; integration #234 |
| US-17.3 | FR-17.3.1–17.3.10; DR-17.3.1–17.3.6 | MedicationService | #136; integration #234 |
| US-18 | FR-18.1–18.9; DR-18.1–18.3 | ExaminationHistoryService | #143; integration #234 |

**Build-to-release trail:** Feature/API PR #271 → database PRs including #284 → frontend PR #272 → examination/history PR #288 → frontend API integration PR #289 → PR #290 into **main @ 7483b7c (12 Dec)**. Final live verification and coverage evidence are archived under issue #234. Later administration/ward/UX changes (PR #292) and the coverage CI update (PR #293) were merged into `develop @ 38b900d` on 13 Dec, not into tagged `main`. Tag `sprint-3` points to `7483b7c`; do not count later changes as part of that release.

| SUBMISSION EVIDENCE | GROUNDED LOCATION / STATUS |
| --- | --- |
| Repository and Sprint 3 baseline | https://github.com/HabibYazar/SoftwareEngineering321 / [main commit 7483b7c](https://github.com/HabibYazar/SoftwareEngineering321/commit/7483b7c9723faeab3cc4f9e8d0f63f5919cc8e66) |
| Sprint 3 SRS and backlog | https://github.com/HabibYazar/SoftwareEngineering321/blob/main/docs/SRS.md  (rev 1.2, Sprint 3 §2.2) |
| Sprint 1 baseline and RACI | https://github.com/HabibYazar/SoftwareEngineering321/tree/main/docs/sprint-1 |
| Sprint 2 NFR, architecture and Figma | https://github.com/HabibYazar/SoftwareEngineering321/tree/main/docs/sprint-2 |
| OpenAPI / CI workflow | https://github.com/HabibYazar/SoftwareEngineering321/blob/main/api/openapi.yaml ; [ci.yml](https://github.com/HabibYazar/SoftwareEngineering321/blob/main/.github/workflows/ci.yml) |
| C4/UML original baseline | https://github.com/HabibYazar/SoftwareEngineering321/tree/main/docs/architecture  (Sprint 2 historically scoped) |
| Implementation PRs | #271 / #272 / #284 / #288 / #289 / #290 |
| Final live QA and tracking | [issue #234 report](https://github.com/HabibYazar/SoftwareEngineering321/issues/234#issuecomment-7659448037) (12 Dec, after PR #290); [issue #233](https://github.com/HabibYazar/SoftwareEngineering321/issues/233) |
| Release tag | [`sprint-3`](https://github.com/HabibYazar/SoftwareEngineering321/tree/sprint-3) → `7483b7c` (pushed 13 Dec) |
| Later develop integrations (not Sprint 3 tagged baseline) | [PR #292](https://github.com/HabibYazar/SoftwareEngineering321/pull/292) and [PR #293](https://github.com/HabibYazar/SoftwareEngineering321/pull/293) merged; [develop @ 38b900d](https://github.com/HabibYazar/SoftwareEngineering321/commit/38b900d51df8a18dfbb39fed6105630e69c9747d) |
| Verified main CI run | [Actions run #163](https://github.com/HabibYazar/SoftwareEngineering321/actions/runs/49016864433), 12 Dec 2026: 3/3 jobs successful |
| Later local checks | Maven 671 tests, 0 failures, 138 skipped; JaCoCo >=50% gate passed. Frontend 193 tests, 193 passed. These local runs test post-tag changes. |
| Updated develop CI run | [Actions run #49152757394](https://github.com/HabibYazar/SoftwareEngineering321/actions/runs/49152757394), 13 Dec 2026: success, backend coverage gate and frontend tests |
| Live browser and coverage verification | [12 Dec results in issue #234](https://github.com/HabibYazar/SoftwareEngineering321/issues/234#issuecomment-7659448037): 849 backend, 178 frontend, 164 SQL, 39 live browser checks; JaCoCo/Istanbul |
| Downloadable verification archive | [HMS-Sprint3-Live-QA-Evidence.zip](https://github.com/user-attachments/files/36269483/HMS-Sprint3-Live-QA-Evidence.zip) — reports, sanitized logs, coverage evidence and 14 screenshots |
| Design prototype | https://www.figma.com/design/zgMOSpFkfdUensVpfB7jgR — Sprint 2 baseline; Sprint 3 frame-by-frame validation not separately confirmed |
| Deployment / demonstration | No public deployment URL provided; local Docker Compose demonstration. See repository README/compose.yaml; actual host ports depend on environment configuration |

## 13. Short Release Readiness Note

**Implemented and live-verified:** all nine Sprint 3 user-story workflows are on main `7483b7c`; 39/39 real browser checks, 849/849 backend tests, 178/178 frontend tests and 164/164 SQL checks passed in the 12 December evidence. **Coverage evidence:** backend JaCoCo line 97.27%; frontend Istanbul line 55.56%, reported separately. **Still pending:** formal QA/PO closure and the specific HB005 rollback test in issue #108. Tag `sprint-3` now exists. Backend >=50% line-coverage enforcement and frontend tests were added on `develop` after the tagged release; they are not on the `sprint-3` commit.

The executed live-flow and coverage reports are now linked in section 12. For full rubric sign-off, QA and Product Owner acceptance and the outstanding #108 verification remain follow-ups. The `sprint-3` tag exists; the CI coverage enforcement is evidenced separately on `develop`. No GitHub changes were performed while preparing this report.

## 14. References and Source Notes

- Final 12 Dec live verification (issue #234): https://github.com/HabibYazar/SoftwareEngineering321/issues/234#issuecomment-7659448037.
- Attached original QA and coverage reports: https://github.com/user-attachments/files/36269483/HMS-Sprint3-Live-QA-Evidence.zip.
- Verified main CI (12 Dec): https://github.com/HabibYazar/SoftwareEngineering321/actions/runs/49016864433; updated develop CI (13 Dec): https://github.com/HabibYazar/SoftwareEngineering321/actions/runs/49152757394.
- Snapshot mapping: tagged Sprint 3 main https://github.com/HabibYazar/SoftwareEngineering321/tree/sprint-3; later develop CI/integration https://github.com/HabibYazar/SoftwareEngineering321/commit/38b900d51df8a18dfbb39fed6105630e69c9747d.


- Course teaching pack: SENG_321_Revised_Assignment_Sprint_1_Project_Foundation (3).pdf (Sprint 1 deliverables, Git-Flow and submission checks).
- Course examples: SENG_321_Revised_Assignment_Sprint_1_Examples (3).md (proposal, RACI, OpenAPI and story examples; fictional domain).
- Course teaching pack: SENG_321_Assignment_Sprint_2_Requirements_UX_Architecture.pdf (SRS, quality, Figma, C4 and UML consistency).
- Course examples: SENG_321_Revised_Assignment_Sprint_2_Examples.md (testable FR/NFR, traceability and UML formats; fictional domain).
- Semester rubric v2: BM321_Software_Engineering_Team_Project_Specification_and_Rubric_v2.pdf (Sprint 3 Week 8 requirements and submission evidence).
