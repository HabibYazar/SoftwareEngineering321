# HMS Community frontend technology stack

The frontend is a React single-page application written in TypeScript and TSX, with CSS for shared styling and JavaScript for Node test files. Vite serves and builds the application. React DOM mounts it in the browser. Spring Boot, PostgreSQL, and Docker Compose belong to the backend or deployment environment.

## Dependencies and tooling

These are the direct dependencies declared by the frontend, with exact versions cross-checked against the lockfile and the local installation used for verification.

| Package | Declared range | Locked and verified installed version | Purpose |
| --- | --- | --- | --- |
| `react` | `^19.2.0` | `19.3.1` | Components, context, and hooks |
| `react-dom` | `^19.2.0` | `19.3.1` | Browser rendering |
| `libphonenumber-js` | `1.13.17` | `1.13.17` | Local country-specific phone validation and E.164 formatting with full metadata |
| `react-day-picker` | `10.0.2` | `10.0.2` | Shared accessible calendar with month and year selection, Turkish locale (Monday first) and Turkish public holiday markers |
| `country-flag-icons` | `1.6.20` | `1.6.20` | SVG country flags for the phone country picker, bundled locally and loaded as a separate CSS chunk (no CDN requests) |
| `typescript` | `~5.9.0` | `5.9.3` | Static type checking |
| `vite` | `^7.1.0` | `7.3.8` | Development server and production bundle |
| `@vitejs/plugin-react` | `^5.0.0` | `5.2.0` | React transforms and Fast Refresh |
| `@types/react` | `^19.2.0` | `19.3.0` | React type declarations |
| `@types/react-dom` | `^19.2.0` | `19.3.0` | React DOM type declarations |

Use Node.js 22.18 or later for the repository's documented test workflow. The locked Vite tooling declares Node support of `^20.19.0 || >=22.12.0`. The tests also import TypeScript directly through Node's built-in type stripping. The package does not define an npm version requirement. The local versions checked were Node.js `26.13.1` and npm `11.20.0`. React DayPicker 10.0.2 declares React and React types `>=16.8.0`, Node `>=18`, typed package exports and an ESM entry point. TypeScript and Vite verify resolution with the locked React 19 stack. Its transitive packages resolve to `@date-fns/tz 1.5.0` and `date-fns 4.4.0`. [Package manifest](../package.json) · [Lockfile](../package-lock.json) · [React DayPicker package metadata](https://github.com/gpbl/react-day-picker/blob/v10.0.2/packages/react-day-picker/package.json)

## Development and verification

Run the following from the frontend directory in PowerShell. Use `npm.cmd ci` to install the lockfile dependencies if they are missing. For HTTP mode, leave the mock flags unset or set them to `false`.

```powershell
$env:VITE_AUTH_MOCK = 'true'
$env:VITE_STAFF_MOCK = 'true'
npm.cmd run dev -- --host 127.0.0.1
```

```powershell
npm.cmd test
npm.cmd run build
```

The build script runs `tsc -b` followed by `vite build`. Tests use Node's built-in runner for contracts, authorization, navigation, validation and synthetic services. A local Vite SSR harness checks accessible patient and calendar markup without opening an HTTP listener. The [frontend README](../README.md) lists synthetic sign-in credentials and remaining manual interaction checks.

Backend references are Java 21 and Spring Boot 3.5.16 from the local Maven manifest, plus PostgreSQL and Flyway migrations inspected read-only. No backend runtime was started for this frontend change.

## Node coverage

### Sprint 3 final integration

All 178 tests passed on Node.js `26.13.1`, including the 165 role-polish baseline tests and 13 new examination integration tests. The standalone TypeScript check and `npm.cmd run build` passed with TypeScript 5.9 and Vite 7.3.8. Vite reported the existing main-chunk size warning. For these checks, the already installed toolchain was reused from a local worktree with the identical lockfile.

The approved temporary Istanbul run also passed all 178 tests. Istanbul instrumented the original TS and TSX before Node type stripping and before Vite's SSR transform. The report merged worker counters and included source files with zero executions in the denominator. Instrumentation ran from the Windows worktree and required no npm manifest or repository configuration changes.

| Frontend source | Files included | Files loaded | Statement | Line | Branch | Function |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Executable `.ts` below `src` | 66 | 60 | 88.98% | 91.31% | 87.48% | 89.03% |
| `.tsx` below `src` | 36 | 19 | 8.81% | 10.70% | 12.81% | 7.62% |
| Total | 102 | 79 | 53.36% (1,595/2,989) | 55.56% (1,299/2,338) | 51.01% (1,402/2,748) | 46.67% (435/932) |

The Istanbul report excludes the declaration-only `src/vite-env.d.ts`, stylesheets, assets, tests and fixtures, build configuration, dependencies and backend code. These results measure frontend source coverage. Whole-project coverage, including the backend and the project-wide Sprint 3 50% requirement, remains unverified.

The built-in Node report remains available for comparison.

```powershell
node --experimental-test-coverage --test-coverage-include-all '--test-coverage-include=src/**/*.ts' '--test-coverage-include=src/**/*.tsx' --test tests/*.test.mjs
```

| Statement | Line | Branch | Function | Scope |
| --- | ---: | ---: | ---: | --- |
| Unavailable | 89.96% | 92.41% | 97.49% | 67 of 67 `.ts` files below `src`, including `vite-env.d.ts`. 0 of 36 `.tsx` files |

The built-in Node report excludes stylesheets, assets, tests and fixtures, Vite configuration, dependencies and backend code. It cannot attribute Vite SSR executions to the original TSX files. Attribution is also incomplete for TS modules reached only through Vite SSR. The built-in report provides no statement metric.

### Role-polish baseline

Node.js `26.13.1` supports the built-in coverage flag. Both runs below passed 165 tests. Run them from `frontend` in PowerShell.

```powershell
node --experimental-test-coverage --test tests/*.test.mjs
node --experimental-test-coverage --test-coverage-include-all '--test-coverage-include=src/**/*.ts' '--test-coverage-include=src/**/*.tsx' --test tests/*.test.mjs
```

| Report | Line | Branch | Function | Files included |
| --- | ---: | ---: | ---: | --- |
| Default | 98.81% | 92.25% | 97.35% | 53 `.ts` application files and `tests/fixtures/turkishNationalId.mjs` |
| Application source with `include-all` | 89.70% | 92.22% | 97.33% | All 66 `.ts` files below `src`, including `vite-env.d.ts` |

The default report omits sources for which Node collected no coverage. The expanded report adds 13 `.ts` sources and scopes the inventory to application source. It can report 100% branch and function values for a file with no measured functions or branches. Repeated expanded runs produced the same line and function results and branch values of 92.22% or 92.29%. Both reports omit all 35 `.tsx` files and CSS. Node counts modules it can load directly through TypeScript stripping. Vite’s SSR transforms allow the markup tests to execute TSX and imports such as `patients/profile/service.ts`, but Node does not attribute those transformed executions to their original files in these reports.

<details>
<summary>Files in the default report</summary>

| Directory | Files |
| --- | --- |
| `src` | `apiProblem.ts` |
| `src/admin/audit` | `mockAuditService.ts`, `model.ts` |
| `src/admin/staff` | `mockStaffManagementService.ts`, `model.ts` |
| `src/appointments` | `httpAppointmentService.ts`, `model.ts` |
| `src/auth` | `authorizedRequest.ts`, `httpAuthService.ts`, `mockAuthService.ts`, `permissions.ts`, `routing.ts`, `session.ts`, `types.ts` |
| `src/clinicalRecords` | `httpClinicalRecordsService.ts`, `model.ts`, `validation.ts` |
| `src/components` | `dateOnly.ts`, `resourceRequest.ts` |
| `src/navigation` | `history.ts` |
| `src/patients` | `fieldFeedback.ts`, `formOptions.ts`, `httpRegistrationService.ts`, `mockPatientStore.ts`, `mockRegistrationService.ts`, `patientProblem.ts`, `phoneNumbers.ts`, `recentPatients.ts`, `registrationAttempt.ts`, `types.ts`, `validation.ts` |
| `src/patients/profile` | `httpProfileService.ts`, `mockProfileService.ts`, `model.ts`, `saveRunner.ts` |
| `src/patients/search` | `httpSearchService.ts`, `mockSearchService.ts`, `model.ts`, `searchRunner.ts` |
| `src/sprintWorkflows` | `http.ts`, `mockSprintServices.ts`, `mode.ts`, `model.ts`, `syntheticReport.ts` |
| `src/staff` | `departments.ts`, `filtering.ts`, `httpDepartmentService.ts`, `httpStaffService.ts`, `mockStaffService.ts`, `pr251DepartmentPreview.ts`, `previewMode.ts`, `types.ts` |
| `src/theme` | `preference.ts` |
| `tests/fixtures` | `turkishNationalId.mjs` |

</details>

The Sprint 3 project-wide 50% requirement remains unverified. To assess it, use an approved coverage setup that maps Vite transforms to original TypeScript and TSX source, includes unexecuted frontend source and measures backend code with the project’s agreed denominator.

## Shared design and layout

- `AppLayout` renders the shared sidebar, page controls, skip link, and main landmark. `Sidebar` contains the role-aware Home link, theme toggle, and sign-out action. It collapses below the shared breakpoint and restores focus to Menu when closed with Escape.
- The app reuses `Button`, `TextField`, `Card`, `Alert`, and `Icon` for consistent semantics and styling. Flex wrapping keeps page controls usable on narrow screens. The shared CSS supplies the typography, focus outline, spacing, and control sizing.
- `DateField` keeps a keyboard-editable date input and loads the shared calendar when opened. Calendar CSS uses theme tokens and is scoped to the date dialog. The phone country and number are form state. The existing API still receives only `phone` and `relativeInformation.phone`. The viewport and sidebar are the existing scroll containers. A CSS selector suppresses the outline only on the programmatically focused sign-in heading.
- The light palette uses warm neutral beige. The dark palette uses navy and charcoal. `tokens.css` defines both palettes, shared spacing and motion. The theme applies through the root `data-theme` attribute and follows the system preference on first load. The user can override it with `hms.theme` in local storage. The reduced-motion preference disables token-based transitions. [Shared components](../src/components) · [Theme tokens](../src/theme/tokens.css)

## Routing and history

The application uses hash addresses, including `#/login`, `#/foundation`, `#/home/<Role>`, and `#/doctors`. The route resolver validates each destination against the active role. `ProtectedRoute` also prevents protected components from mounting without the required role.

Normal in-app links add native browser entries. App Back and Forward traverse adjacent entries recorded by the current document and role, so they cannot leave the application. Native browser navigation can traverse the browser's full history and every application entry is checked on arrival. An unfamiliar entry or an auth change starts a new range for the app controls. History metadata contains only an opaque range marker and an index. [History logic](../src/navigation/history.ts)

The Home link opens the active user's role workspace. Refresh repeats the doctor and department reads, architecture health, and Administrator demo reads on those pages. It also repeats an eligible patient search. It is disabled on the sign-in and role landing pages, which have no refreshable data. Reloading the entire document requires the user to sign in again.

## Authentication, HTTP, and integration

`AuthProvider` and the protected business HTTP clients share the in-memory session. Logout clears it immediately and attempts server-side invalidation. A current protected `401` returns the user to sign-in, while `403` reports the denied operation and keeps the session. [US-02](US-02-frontend.md) The application persists the theme preference and keeps authentication data in memory.

Business HTTP service factories have injectable `fetch` implementations for testing. The versioned base path is `/api/v1`. Vite proxies `/api` to `http://localhost:8080` in development. Container Nginx sends that path to `backend:8080`. Authentication, patient services, the directory and Administrator screens opt into their own development-only mocks. The two unmerged US-09 HTTP previews require separate development flags. HTTP failures surface as errors. [OpenAPI contract](../../api/openapi.yaml) · [Vite proxy](../vite.config.ts) · [Nginx proxy](../nginx.conf)

Use only synthetic accounts and records. Mock and controlled HTTP results establish frontend behavior. Live authentication, token revocation, and Spring Boot/PostgreSQL verification still require their actual backend environments. Server-side authorization for the directory must also be aligned with the documented contract. [US-01](US-01-frontend.md) · [US-09](US-09-frontend.md)
