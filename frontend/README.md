# HMS Community frontend

HMS Community is an educational hospital-management prototype. The React frontend shares a role-aware layout, warm neutral and navy themes, and accessible forms. Use synthetic accounts and records in every demo.

See the [Sprint 3 and Final Sprint frontend guide](SPRINT3_FINAL_README.md) for the issue inventory, API mapping and local demo steps.

| Story | Frontend workflow |
| --- | --- |
| US-01 and US-02 | Staff sign-in/sign-out and role-aware navigation |
| US-06, US-07 and US-08 | Register, search and edit patients |
| US-09 | Doctor directory with a synthetic demo and opt-in development HTTP previews |
| US-04 | Administrator audit viewer with synthetic, read-only events |
| US-05 | Administrator staff, role and department assignment simulation |

## Local development

Use Node 22.18 or later. With the existing locked dependencies available, run the commands below from `frontend`. Developers setting up the project separately can use `npm.cmd ci` to install the locked packages.

```powershell
$env:VITE_AUTH_MOCK = 'true'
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

## Shared form controls and theme

- **Phone** — Select the country or territory next to each patient or relative phone in Register a patient or Edit patient profile. The default is Türkiye. Enter a national number or paste an international number. A complete number switches the selector when the country can be identified. A shared calling code can stay international when the country cannot be determined. `libphonenumber-js 1.13.17` validates locally with full numbering metadata and sends new or edited values in E.164 through the existing phone fields. Compatible saved phone strings are kept on unrelated edits. The form identifies legacy values that need correction.
- **Dates** — Use the calendar button to choose a day. The month and year controls support direct jumps, including birth years. Use the arrow keys in the grid and Escape to close. Optional dates can be cleared. `react-day-picker 10.0.2` uses the existing date boundaries and keeps `YYYY-MM-DD` values. Appointment and clinical dates use the hospital day, audit filters use UTC, and birth dates retain the existing local-day limit.
- **Theme and focus** — The sidebar and document scrollbars follow Light Mode and Dark Mode. The sign-in heading keeps programmatic focus without displaying a rectangle. Interactive controls retain their visible focus indicators.

Manual verification remains for Chrome, Edge and Firefox. Compare both themes and forced colors on a page and sidebar long enough to scroll. Check the sign-in heading and keyboard focus on form controls. Check calendar focus on open, close and Escape, layout on desktop and mobile, and phone selection, paste and caret behavior in both patient forms. Automated verification uses synthetic fixtures and controlled responses. Live backend verification remains pending.

## Verification

```powershell
npm.cmd test
npm.cmd run build
```

Tests use Node’s runner, injected HTTP responses and local Vite rendering. [Technology and verified versions](docs/TECH_STACK.md) · [US-04](docs/US-04-frontend.md) · [US-05](docs/US-05-frontend.md)

The team-feedback changes passed 156 tests, including the 141 baseline cases. The production build passed with Vite's main-chunk size warning. The calendar code loads separately when the date dialog opens.
