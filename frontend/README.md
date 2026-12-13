# HMS Community frontend

HMS Community is an educational hospital-management prototype. The React frontend shares a role-aware layout, warm neutral and navy themes, and accessible forms. Use synthetic accounts and records in every demo.

See the [Sprint 3 and Final Sprint frontend guide](SPRINT3_FINAL_README.md) for the issue inventory, API mapping and local demo steps.

| Story | Frontend workflow |
| --- | --- |
| US-01 and US-02 | Staff sign-in/sign-out and role-aware navigation |
| US-06, US-07 and US-08 | Patient registration, search, read-only profiles and editing |
| US-09 | Doctor directory with a synthetic demo and opt-in development HTTP previews |
| US-04 | Administrator audit viewer with synthetic, read-only events |
| US-05 | Administrator staff, role and department assignment simulation |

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

**These accounts belong to frontend development MOCK mode.**
In particular, `admin.demo` is not automatically provisioned by the
production Docker database. Follow the
[Sprint 2 Docker demo guide](../docs/sprint-2/demo-and-qa.md)
to bootstrap a real local Administrator.

The sign-in fixtures share the synthetic password `DemoOnly!321`. Demo staff-management changes cannot change these sign-in accounts, passwords, app route permissions or any server state.

## HTTP mode and previews

With mock flags off, authentication and patient workflows use the merged versioned contracts through the existing `/api` proxy when a compatible backend is available. Search requires a national ID or name. The recent patient list contains only records registered in the current session. The server does not offer full patient listing.

Production builds (`npm run build`, Docker/Nginx) always use the merged US-09 contracts `GET /api/v1/staff` and `GET /api/v1/departments` (`{ id, name }`). The backend reads them from PostgreSQL and requires the `DOCTOR_DIRECTORY_VIEW` permission (Receptionist; Administrator holds every permission). In `npm run dev` the directory stays offline unless you disable `VITE_STAFF_MOCK` and enable the flags you need:

- `VITE_STAFF_HTTP_PREVIEW=true` uses the staff GET contract.
- `VITE_DEPARTMENTS_HTTP_PREVIEW=true` uses the department GET contract and expects `{ id, name }`.
- `VITE_DEPARTMENTS_PR251_COMPAT=true` (DEV only, with the department flag) keeps the legacy `{ id, department }` adapter for old local backends; the current backend returns `{ id, name }`.

An HTTP failure stays in HTTP mode and never enables mock data. Audit listing and staff account management have no approved HTTP endpoints. [Backend integration and blockers](docs/backend-integration/README.md)

## Physician patient access and daily schedule

Physicians can open **Search patients** from their sidebar or workspace and choose **View profile**. The UUID route `#/patients/view/<uuid>` shows the patient’s details, birth date and saved patient and relative phone numbers, including international prefixes. It displays **Read-only profile** and a **Back to search** link. Administrator and Receptionist retain registration and the existing edit route. The profile reads through the existing GET endpoint, and updates require the separate edit grant. [US-02 permission matrix](docs/US-02-frontend.md) · [V12 PR #278](https://github.com/HabibYazar/SoftwareEngineering321/pull/278)

**Today’s schedule** keeps cancelled appointments in their original time order and shows a muted row with a **Cancelled** label in both themes. **Open record** remains available, and a cancelled appointment has no examination start or completion action. [US-14 #101](https://github.com/HabibYazar/SoftwareEngineering321/issues/101) · [Frontend #104](https://github.com/HabibYazar/SoftwareEngineering321/issues/104) · [Product Owner feedback #234](https://github.com/HabibYazar/SoftwareEngineering321/issues/234#issuecomment-7344196719)

### Manual browser checks

1. Run the local development commands above. With `reception.demo`, add a synthetic patient or edit an existing `Avery` demo profile. Use a birth date such as `2000-02-29` and two synthetic international contact numbers, for example `+44 20 7946 0958` and `+1 416 555 0123`. Save and sign out in the same tab. Repeat the edit-link and registration checks with `admin.demo`.
2. Sign in as `doctor.demo`, search for the saved patient and open **View profile**. Check the date, both phone prefixes, the **Read-only profile** label and the absence of editable controls. Use **Back to search**, browser Back/Forward and the app navigation controls. Confirm the query is retained when returning to search and that there is no unsaved-form prompt. From the active app, try `#/patients/register` and `#/patients/edit/<same-uuid>` directly. Each should return to the Physician workspace. In HTTP mode on a disposable backend with V12 applied, confirm that viewing issues only patient GETs in DevTools and that the role cannot reach registration or editing.
3. In demo mode with `reception.demo`, open **Appointments**, select Cardiology and Dr. Demo Rowan, then cancel the preseeded appointment for today. If slots are available, book a second appointment for today and leave it scheduled. Switch to `doctor.demo` in the same tab. Open **Today’s schedule** and verify that the cancelled appointment remains in time order alongside any other appointments for Dr. Demo Rowan, while Dr. Demo Devon’s seeded appointment is absent. Open the cancelled row to verify clinical record access and that it offers neither **Start examination** nor **Complete examination**.
4. Check the profile and schedule in Light Mode, Dark Mode, and forced colors with keyboard navigation and a narrow viewport. Confirm the status remains readable, the table scrolls, and the muted row treatment applies only to cancelled appointments. As Nurse, Patient Care Assistant, Lab Technician and Cleaning Staff, verify that patient search, view, register and edit addresses return to the role’s workspace.

## Shared form controls and theme

- **Phone** — Select the country or territory next to each patient or relative phone in Register a patient or Edit patient profile. The selector shows flags from `country-flag-icons 1.6.20` and can be searched by English or Turkish country name or by calling code (for example `+90`). The default is Türkiye. Enter a national number or paste an international number. A complete number switches the selector when the country can be identified. A shared calling code can stay international when the country cannot be determined. `libphonenumber-js 1.13.17` validates locally with full numbering metadata and sends new or edited values in E.164 through the existing phone fields. Compatible saved phone strings are kept on unrelated edits. The form identifies legacy values that need correction.
- **Dates** — Use the calendar button to choose a day. The month and year controls support direct jumps, including birth years. Use the arrow keys in the grid and Escape to close. Optional dates can be cleared. `react-day-picker 10.0.2` uses the existing date boundaries and keeps `YYYY-MM-DD` values. Appointment and clinical dates use the hospital day, audit filters use UTC, and birth dates retain the existing local-day limit. The calendar uses the Turkish locale with Monday as the first day, marks weekends and Turkish public holidays (religious holidays follow the Umm al-Qura calendar; Arife days are half days) and lists the month's holidays. Dates are shown as `DD.MM.YYYY`.
- **Theme and focus** — The sidebar and document scrollbars follow Light Mode and Dark Mode. The sign-in heading keeps programmatic focus without displaying a rectangle. Interactive controls retain their visible focus indicators.

Manual verification remains for Chrome, Edge and Firefox. Compare both themes and forced colors on a page and sidebar long enough to scroll. Check the sign-in heading and keyboard focus on form controls. Check calendar focus on open, close and Escape, layout on desktop and mobile, and phone selection, paste and caret behavior in both patient forms. Automated verification uses synthetic fixtures and controlled responses. Live backend verification remains pending.

## Verification

```powershell
npm.cmd test
npm.cmd run build
```

Tests use Node’s runner, injected HTTP responses and local Vite rendering. [Technology and verified versions](docs/TECH_STACK.md) · [US-04](docs/US-04-frontend.md) · [US-05](docs/US-05-frontend.md)

The role and schedule update passed all 165 frontend tests, including the 156 baseline scenarios. The production build passed with Vite’s existing main-chunk size warning. Node’s default coverage report covers 53 TypeScript files and a test fixture. Live Spring Boot and PostgreSQL verification is pending. [Coverage scope, limitations and verified versions](docs/TECH_STACK.md#node-coverage) · [Sprint 3 integration blockers](SPRINT3_FINAL_README.md#f-progress-and-verification-matrix)
