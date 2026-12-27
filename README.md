# HMS Community — Hospital Management System

**BM321 / SENG321 · Software Engineering · Team 15 · Final submission (27 December 2026)**

[Repository](https://github.com/HabibYazar/SoftwareEngineering321) · [Requirements (SRS)](docs/SRS.md) · [Architecture](docs/architecture/README.md) · [GitHub Issues](https://github.com/HabibYazar/SoftwareEngineering321/issues) · [Pull Requests](https://github.com/HabibYazar/SoftwareEngineering321/pulls) · [CI results](https://github.com/HabibYazar/SoftwareEngineering321/actions/runs/52146710539)

HMS Community is a browser-based, single-hospital **Hospital Management System (HMS/HBYS)** developed as an educational team project. It supports connected workflows for staff administration, patient care, appointments, examinations, laboratory work, inpatient beds and reporting. The application runs as a **modular monolith** with a React frontend, Spring Boot backend and PostgreSQL database.

> **Educational prototype — not for clinical use.** Use synthetic data only. This application is not a medical device or a production-ready hospital information system. Do not connect it to real hospital systems or enter real patient data.

## Final implementation scope

The following features are implemented in the final integrated source, subject to the acceptance evidence and limitations documented in the [SRS](docs/SRS.md) and [integration review](https://github.com/HabibYazar/SoftwareEngineering321/issues/236).

| Area | Final implementation |
|---|---|
| Authentication & authorization | Staff sign-in/sign-out, session handling, role-based access control, permission administration, password-change flows and audit logging. |
| Staff & departments | Staff accounts, clinician directory, departments, physician assignments, working hours and shifts. |
| Patients | Registration, search, profiles, updates, validation and concurrency-conflict handling. |
| Appointments | Scheduling, conflict checks, rescheduling, cancellation, check-in, waiting and no-show handling. |
| Outpatient examinations | Examination workflows, clinical notes, diagnoses and related patient medical information. |
| Medical records & reports | Medical history, allergies, medication information, medical reports and document/export workflows. |
| Laboratory | Test requests, synthetic result entry and reviewing results within clinical workflows. |
| Inpatient & wards | Ward and bed management, occupancy, admissions, responsible physician, discharge summary, discharge and maintenance workflows. |
| Analytics & administration | Operational dashboards, workload views, audit/activity filtering and export capabilities. |

The final implementation extends the Sprint 2 foundation. Earlier Sprint 2 documentation and planned diagrams are retained as historical project evidence; they should not be read as the final feature-status checklist. See the [final-revision SRS](docs/SRS.md) for the authoritative requirements and the [integration reviews](https://github.com/HabibYazar/SoftwareEngineering321/issues/236) for verification history.

## Technology stack

| Layer | Technologies |
|---|---|
| Frontend | React 19, TypeScript, Vite, Nginx |
| Backend | Java 21, Spring Boot 3.5, Spring Security, JDBC / `JdbcClient` |
| Database | PostgreSQL 17, Flyway migrations |
| Automation | Docker Compose, GitHub Actions, Maven, Node.js test runner, JaCoCo |
| Quality analysis | SonarQube Community Build; Playwright (external final-submission browser test suite) |

### Architecture

```mermaid
flowchart LR
    User[Hospital staff / browser] --> UI[React + TypeScript frontend]
    UI -->|HTTP| Nginx[Nginx reverse proxy]
    Nginx -->|/api/v1| Backend[Java 21 / Spring Boot modular monolith]
    Backend --> DB[(PostgreSQL 17)]
    Flyway[Flyway migrations] --> DB
```

The backend is a single deployable service organized into internal functional modules (`patients`, `appointments`, `staff`, `departments`, `outpatient`, `records`, `laboratory`, `inpatient`, `security` and `analytics`). Its architecture is intended for a **single hospital on a private network**, not as a public clinical service.

Further design and decisions:

- [Architecture documentation and diagram index](docs/architecture/README.md)
- [C4 context](docs/architecture/c4-context.mmd) · [C4 containers](docs/architecture/c4-container.mmd) · [C4 components](docs/architecture/c4-components.mmd)
- [Database ER diagram](docs/architecture/database-er.mmd) · [UML implementation diagram](docs/architecture/uml-implementation-class.mmd)
- [Architecture decision: modular monolith](docs/adr/0001-modular-monolith.md)
- [API contract (OpenAPI)](api/openapi.yaml)

## Run the application with Docker

**Prerequisites:** Docker Desktop (or Docker Engine) and Docker Compose. From the repository root:

```bash
docker compose up --build -d
docker compose ps
```

Once the containers are ready:

- **Web application:** http://localhost (default host binding `127.0.0.1:80`).
- **Backend:** http://127.0.0.1:8080 (default host binding).
- **PostgreSQL:** accessible to Compose services on the internal Docker network; it is not published on a host port.

Port overrides can be set using `HMS_HTTP_PORT` and `HMS_BACKEND_PORT` in a local `.env` file. Startup order is database → Flyway migrations → database initialization → backend → frontend. The database and backend have health checks.

### First-time administrator account

A fresh database **does not automatically create an Administrator**. Before its first startup, configure a local, strong administrator username and password using `HMS_BOOTSTRAP_ADMIN_USERNAME` and `HMS_BOOTSTRAP_ADMIN_PASSWORD` in an ignored `.env` file or temporary environment variables. An initial Administrator is created only when none already exists. The first sign-in requires a password change.

Six synthetic staff accounts are provided for local demonstrations. Consult the [Docker demo/account guide](docs/sprint-2/demo-and-qa.md) for local account and first-time setup details. **Never commit credentials or use demo passwords in any real environment.**

### Stop safely

```bash
docker compose down
```

This preserves the persistent database volume. **Do not run `docker compose down -v` unless you deliberately intend to erase the local database.**

## Automated tests and validation

### Run the shared CI test suite locally

From the repository root:

```bash
docker compose -f compose.yaml -f compose.test.yaml run --rm all_tests
```

The test configuration defines OpenAPI validation, frontend test/build, backend tests with JaCoCo, SQL schema checks and PostgreSQL integration tests. The CI pipeline also verifies Docker backend startup. Test services use a separate test database volume rather than the normal demonstration database volume.

For focused runs:

```bash
docker compose -f compose.yaml -f compose.test.yaml run --rm backend_tests
docker compose -f compose.yaml -f compose.test.yaml run --rm backend_postgres_tests
```

The PostgreSQL test target requires its Compose database prerequisites. The complete `all_tests` target is the recommended repeatable test entry point.

### Last verified automated results

**Verification date:** 27 December 2026. The latest successful [GitHub Actions run](https://github.com/HabibYazar/SoftwareEngineering321/actions/runs/52146710539) checked commit `4065e06a` on `develop`. That commit's **Git tree is identical** to merged final `main` commit [`2968ffd0`](https://github.com/HabibYazar/SoftwareEngineering321/commit/2968ffd0f6547a05b4d168c692cdca1149bf38f2) (PR [#379](https://github.com/HabibYazar/SoftwareEngineering321/pull/379)). The CI result is for the identical source tree, **not** a separate `main` workflow execution.

| Check | Verified result |
|---|---|
| GitHub Actions | **7 / 7 jobs successful** |
| Backend unit/component tests | **1,303 executed/recorded; 1,061 passed, 0 failed, 242 skipped** |
| PostgreSQL integration tests | **902 passed, 0 failed** |
| Frontend tests | **370 passed** (final integration verification) |
| Database validation | **14 SQL test files passed** |
| OpenAPI validation | **Passed** |
| Docker backend startup smoke test | **Passed** |
| Playwright browser/API smoke tests | **5 passed, 0 failed** (separately executed on local Docker) |
| Full product workflow demonstration | **23 manual steps passed** (not an automated E2E suite) |

**Evidence:** [GitHub Actions run and downloadable artifacts](https://github.com/HabibYazar/SoftwareEngineering321/actions/runs/52146710539), [final integration discussion](https://github.com/HabibYazar/SoftwareEngineering321/issues/236), and the separate SonarQube, integration and E2E reports supplied with the **BM321 Teams final submission**. The Playwright suite and its HTML/JUnit outputs were prepared outside this repository; they are **not claimed as committed repository files**.

### SonarQube static analysis

The source tree was scanned using SonarQube Community Build on 27 December 2026.

| Metric | Recorded value |
|---|---|
| Configured Quality Gate | **PASSED** |
| Overall reported code coverage | **29.3%** |
| Technical debt (`sqale_index`) | **227 minutes (3 h 47 min)** |
| Bugs | **9** |
| Vulnerabilities flagged | **1** (requires human review) |
| Code smells | **42** |
| Duplicated lines | **0.0%** |

SonarQube's overall coverage is **not** the same metric as the backend's JaCoCo line-coverage gate (minimum 50%). The static-analysis results include incomplete frontend coverage information. A passing quality gate does **not** mean that all code issues or security concerns have been resolved. The detailed issue list, risk assessment and evidence screenshot are attached to the final submission; the local `localhost:9000` SonarQube dashboard is not publicly accessible.

## Project management and documentation

- [Final SRS / Product Backlog](docs/SRS.md)
- [Architecture documentation](docs/architecture/README.md)
- [Sprint 3 submission evidence](docs/sprint-3/HMS_Community_Sprint3_TESLIM.md)
- [Sprint 2 baseline records](docs/sprint-2/README.md)
- [GitHub Issues](https://github.com/HabibYazar/SoftwareEngineering321/issues)
- [Pull requests and review history](https://github.com/HabibYazar/SoftwareEngineering321/pulls)
- [Final `develop` → `main` integration PR #379](https://github.com/HabibYazar/SoftwareEngineering321/pull/379)
- [GitHub Actions CI workflow](.github/workflows/ci.yml)
- [Team RACI matrix](docs/sprint-1/raci.md)
- [Contribution evidence and attribution](CONTRIBUTIONS.md) *(this file primarily documents Sprint 1; for subsequent work consult GitHub PR/commit history)*

### Team 15

| Member | Student ID | GitHub | Assigned project role |
|---|---|---|---|
| Habib Yazar | 230204040 | [@HabibYazar](https://github.com/HabibYazar) | Lead Software Architect / Technical Lead |
| Hüseyin Tutak | 230205042 | [@huseyin-tutak](https://github.com/huseyin-tutak) | Product Owner / Requirements Engineer |
| Ali Ardıl Erkol | 230204019 | [@AliArdilErkol](https://github.com/AliArdilErkol) | Scrum Master / Agile Process Coach |
| Yusuf Arda Şanlı | 240201906 | [@Ekejje](https://github.com/Ekejje) | QA / Test Automation |
| Yılmaz Şanlı | 240201905 | [@Zmly007](https://github.com/Zmly007) | DevOps / CI/CD |
| Arda Servet Usta | 230204050 | [@ardaservetusta-lang](https://github.com/ardaservetusta-lang) | Implementation / Integration |

The table records formal project roles, **not an assertion that each person exclusively implemented the corresponding subsystem**. Actual implementation, testing and reviews are traceable to GitHub commits, PRs and issues.

### Git workflow

`develop` is the integration branch, and `main` contains accepted release snapshots. Feature and fix branches are integrated through reviewed pull requests and required CI checks; the final integration was [PR #379](https://github.com/HabibYazar/SoftwareEngineering321/pull/379). Release tags are created from approved `main` commits.

## Limitations and responsible use

HMS Community is a course prototype with synthetic accounts, patients and test results. It is **not** cleared for clinical operations or internet-facing deployment. Production use would require a separate security review, hardened secret management, TLS, infrastructure monitoring and backup/restore procedures, legal/regulatory compliance and comprehensive clinical validation. The [SRS](docs/SRS.md) documents feature decisions, limitations and acceptance criteria.

## License

The repository includes the [Apache License 2.0 text](LICENSE). Any public distribution remains subject to verifying contributor rights and relevant university policies. See the [open-core boundary ADR](docs/adr/0003-open-core-boundary.md).
