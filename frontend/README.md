# HMS Community frontend

HMS Community is an educational hospital-management prototype. The React frontend shares a role-aware layout, warm neutral and navy themes, and accessible forms. Use synthetic accounts and records in every demo.

The [Sprint 3 frontend guide](SPRINT3_FINAL_README.md) records the original issue inventory and demo walkthroughs. The sections below describe the current implementation.

| Area | Connected workflows in HTTP mode |
| --- | --- |
| Authentication | Staff sign-in and sign-out, session restoration on reload, and role-protected routes. Doctor and Physician are distinct roles with their own grants. |
| Patients and appointments | Patient registration, name or national ID search, read-only profiles and editing for authorized roles. Appointment booking, rescheduling and cancellation use server availability and conflict responses. |
| Physician and Doctor workspaces | Own daily schedule, examination start and completion, examination history, clinical notes, medical history, medications and reports when authorized. |
| Inpatient care | Ward occupancy, admissions and discharge, ward and bed management, and cleaning. A discharged bed enters the cleaning queue and becomes available when cleaning is completed. |
| Staff and oversight | Doctor directory, staff accounts and username editing, departments, weekly doctor working hours, physician shifts, role permissions and audit logs. |

## Local development

Use Node 22.18 or later. With the existing locked dependencies available, run the commands below from `frontend`. Developers setting up the project separately can use `npm.cmd ci` to install the locked packages.

```powershell
$env:VITE_AUTH_MOCK = 'true'
$env:VITE_SPRINT_WORKFLOWS_MOCK = 'true'
$env:VITE_PATIENT_REGISTRATION_MOCK = 'true'
$env:VITE_PATIENT_SEARCH_MOCK = 'true'
$env:VITE_PATIENT_PROFILE_MOCK = 'true'
$env:VITE_STAFF_MOCK = 'true'
$env:VITE_ADMIN_AUDIT_MOCK = 'true'
$env:VITE_ADMIN_STAFF_MOCK = 'true'
npm.cmd run dev -- --host 127.0.0.1
```

Open the loopback URL Vite prints. Flags default to false and are opt-in for development builds only. You can set them in an ignored `.env.local` for your own development session. Enable the three patient demo flags together to share the synthetic patient store across registration, search and editing.

| Synthetic username | Role |
| --- | --- |
| admin.demo | Administrator |
| reception.demo | Receptionist |
| doctor.demo | Physician |
| nurse.demo | Nurse |
| care.demo | Patient Care Assistant |
| lab.demo | Lab Technician |
| cleaning.demo | Cleaning Staff |
| clinician.demo | Doctor |

**These accounts belong to frontend development MOCK mode.**
In particular, `admin.demo` is not automatically provisioned by the
local Docker database. Follow the
[Sprint 2 Docker demo guide](../docs/sprint-2/demo-and-qa.md)
to bootstrap a real local Administrator.

The sign-in fixtures share the synthetic password `DemoOnly!321`. Demo staff-management changes cannot change these sign-in accounts, passwords, app route permissions or any server state.

The explicit demo includes ward and bed management, a cleaning queue and physician shifts. Workflow records are held in the tab and reset on reload. The demo sign-in session can survive reload independently of those records.

## HTTP mode and development previews

Start with the mock flags off in a fresh shell or configure them explicitly as shown in [the frontend environment example](.env.example). Vite forwards `/api` requests to `http://localhost:8080` by default. The Docker frontend proxies them through Nginx to its Spring Boot service. Use the [Docker guide](../docs/sprint-2/demo-and-qa.md) for local Administrator bootstrap and the [Compose configuration](../compose.yaml) for service ports. Development fixtures and database accounts are separate. In the Docker seed, `doctor.demo` is a Physician. Doctor accounts can be created through Staff Management on a backend with V21 applied.

Production builds use `GET /api/v1/staff` and `GET /api/v1/departments` with the canonical department fields `id` and `name`. The directory requires the `DOCTOR_DIRECTORY_VIEW` permission. In Vite development mode, keep `VITE_STAFF_MOCK=false` and enable the HTTP previews as needed:

- `VITE_STAFF_HTTP_PREVIEW=true` enables the staff GET contract.
- `VITE_DEPARTMENTS_HTTP_PREVIEW=true` enables the canonical department GET contract.
- `VITE_DEPARTMENTS_PR251_COMPAT=true` enables the legacy department field adapter in development with the department flag enabled. Leave it false with the current backend.

Patient search requires a national ID or name. The recent-patient list contains only records registered during the current session. Request errors surface in the HTTP interface and do not enable demo data.

## Administrator workspace

The grouped navigation provides access to patient workflows, inpatient operations, staff management and audit oversight. Staff Management supports editing usernames, assigning departments, account activation and deactivation, and temporary password reset. Administrator self-account protections still apply. Audit logs support username, action and date filters and display timestamps in `Europe/Istanbul`.

The Home analytics read `GET /api/v1/wards`. Summary cards show total, occupied, available, cleaning and out-of-service beds, plus occupied beds as a percentage of all beds in active wards. Stacked bars compare bed capacity and status by ward. A hospital-wide donut shows the same statuses with counts and percentages. The figures describe the current snapshot.

The role permissions panel lists all eight roles on the current backend and groups permissions by category. Search and category filters help locate grants. Doctor and Physician grants are managed separately, Administrator grants are protected, and changes are shown from server-confirmed data. The panel loads the matrix with GET and grants or revokes permissions with PUT or DELETE. Updates are addressed by role and permission code.

## Known HTTP limitations

- **Laboratory:** The current backend has no lab-order or result controller routes for this frontend. The worklist displays an unavailable state in HTTP mode. The synthetic laboratory workflow remains available in explicit demo mode.
- **Appointment check-in:** The current backend has no appointment check-in route. Booking, rescheduling, cancellation and physician examinations are separate supported workflows.

## Physician and Doctor patient access and daily schedule

Physicians and Doctors can open **Search patients** from their sidebar or workspace and choose **View profile**. The UUID route `#/patients/view/<uuid>` shows the patient’s details, birth date and saved patient and relative phone numbers, including international prefixes. It displays **Read-only profile** and a **Back to search** link. Administrator and Receptionist retain registration and the existing edit route. The profile reads through the existing GET endpoint, and updates require the separate edit grant. [US-02 permission matrix](docs/US-02-frontend.md) · [V12 PR #278](https://github.com/HabibYazar/SoftwareEngineering321/pull/278)

**Physician schedule** keeps cancelled appointments in their original time order and shows a muted row with a **Cancelled** label in both themes. **Open record** remains available, and a cancelled appointment has no examination start or completion action. [US-14 #101](https://github.com/HabibYazar/SoftwareEngineering321/issues/101) · [Frontend #104](https://github.com/HabibYazar/SoftwareEngineering321/issues/104) · [Product Owner feedback #234](https://github.com/HabibYazar/SoftwareEngineering321/issues/234#issuecomment-7344196719)

### Manual browser checks

1. Run the local development commands above. With `reception.demo`, add a synthetic patient or edit an existing `Avery` demo profile. Use a birth date such as `2000-02-29` and two synthetic international contact numbers, for example `+44 20 7946 0958` and `+1 416 555 0123`. Save and sign out in the same tab. Repeat the edit-link and registration checks with `admin.demo`.
2. Sign in as `doctor.demo`, search for the saved patient and open **View profile**. Check the date, both phone prefixes, the **Read-only profile** label and the absence of editable controls. Use **Back to search**, browser Back/Forward and the app navigation controls. Confirm the query is retained when returning to search and that there is no unsaved-form prompt. From the active app, try `#/patients/register` and `#/patients/edit/<same-uuid>` directly. Each should return to the Physician workspace. In HTTP mode on a disposable database with the current migrations applied, confirm that viewing issues only patient GETs in DevTools and that the role cannot reach registration or editing.
3. In demo mode with `reception.demo`, open **Appointments**, select Cardiology and Dr. Demo Rowan, then cancel the preseeded appointment for today. If slots are available, book a second appointment for today and leave it scheduled. Switch to `doctor.demo` in the same tab. Open **Physician schedule** and verify that the cancelled appointment remains in time order alongside any other appointments for Dr. Demo Rowan, while Dr. Demo Devon’s seeded appointment is absent. Open the cancelled row to verify clinical record access and that it offers neither **Start examination** nor **Complete examination**.
4. Check the profile and schedule in Light Mode, Dark Mode, and forced colors with keyboard navigation and a narrow viewport. Confirm the status remains readable, the table scrolls, and the muted row treatment applies only to cancelled appointments. As Nurse, Patient Care Assistant, Lab Technician and Cleaning Staff, verify that patient search, view, register and edit addresses return to the role’s workspace.

## Shared form controls and theme

- **Phone** — Select the country or territory next to each patient or relative phone in Register a patient or Edit patient profile. The selector shows flags from `country-flag-icons 1.6.20` and can be searched by English or Turkish country name or by calling code (for example `+90`). The default is Türkiye. Enter a national number or paste an international number. A complete number switches the selector when the country can be identified. A shared calling code can stay international when the country cannot be determined. `libphonenumber-js 1.13.17` validates locally with full numbering metadata and sends new or edited values in E.164 through the existing phone fields. Compatible saved phone strings are kept on unrelated edits. The form identifies legacy values that need correction.
- **Dates** — Use the calendar button to choose a day. The month and year controls support direct jumps, including birth years. Use the arrow keys in the grid and Escape to close. Optional dates can be cleared. `react-day-picker 10.0.2` uses the existing date boundaries and keeps `YYYY-MM-DD` values. Appointment and clinical dates use the hospital day, HTTP audit timestamps use Europe/Istanbul, and birth dates retain the existing local-day limit. The calendar uses the Turkish locale with Monday as the first day, marks weekends and Turkish public holidays (religious holidays follow the Umm al-Qura calendar; Arife days are half days) and lists the month's holidays. Dates are shown as `DD.MM.YYYY`.
- **Theme and focus** — The sidebar and document scrollbars follow Light Mode and Dark Mode. The sign-in heading keeps programmatic focus without displaying a rectangle. Interactive controls retain their visible focus indicators.

For browser regression checks, compare both themes and forced colors on a page and sidebar long enough to scroll. Check keyboard focus, calendar open and close behavior, narrow layouts, and phone selection, paste and caret behavior in both patient forms.

## Verification

```powershell
npm.cmd test
npm.cmd run build
```

Browser tests use `playwright 1.57.0`, a development dependency that is not part of the production bundle. `npm.cmd ci` installs it and `npm.cmd run test:e2e` runs the suite against a dedicated, seeded test stack only. The [browser test guide](e2e/README.md) lists the browser setup and the required `HMS_E2E_*` variables.

Tests use Node’s runner, injected HTTP responses and local Vite rendering. [Technology and verified versions](docs/TECH_STACK.md) · [US-04](docs/US-04-frontend.md) · [US-05](docs/US-05-frontend.md)

Docker integration was verified against Spring Boot and a fresh PostgreSQL 17 database using a separate Compose project, network, volume and loopback backend port. Flyway applied V1–V21 and the six repeatable synthetic seed migrations. The live checks covered all eight roles and restricted routes, permission grant and revoke, staff username edits and self-account protection, patient and appointment workflows, examinations and clinical reads, admissions and discharge, all four bed states, cleaning, shifts, and audit filters. Laboratory and check-in were checked separately and remain unavailable in HTTP mode.

Browser checks against the isolated backend covered reload and route protection, dashboard counts against the ward response, permission keyboard controls, and layouts from 320 to 1920 px in both themes. Controlled response checks covered loading, empty and malformed ward responses and an interrupted permission update. The full frontend suite, TypeScript and production build passed at the workflow checkpoint. Vite reported its bundle-size warning for the main chunk.
