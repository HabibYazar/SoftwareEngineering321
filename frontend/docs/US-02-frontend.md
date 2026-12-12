# US-02 role-based access control

The sidebar, workspace cards, direct-route resolver and render guard share the same permission table. Signed-out visitors to protected addresses go to sign-in. Signed-in users without the specific grant return to their role home. Architecture remains public. [US-02 #130](https://github.com/HabibYazar/SoftwareEngineering321/issues/130) · [Frontend #135](https://github.com/HabibYazar/SoftwareEngineering321/issues/135)

| Role | Search and view patients | Register patients | Edit profiles | Doctor directory | Audit and staff demos |
| --- | --- | --- | --- | --- | --- |
| Administrator | Yes | Yes | Yes | Yes | Yes |
| Receptionist | Yes | Yes | Yes | Yes | — |
| Physician | Yes | — | — | — | — |
| Nurse, Patient Care Assistant, Lab Technician, Cleaning Staff | — | — | — | — | — |

V12 grants Physician `PATIENT_VIEW` for the existing patient search and profile GETs. The frontend applies `searchPatients` and `viewPatientProfiles` to these reads. `registerPatients` and `editPatients` still map to `PATIENT_CREATE` and `PATIENT_UPDATE` for Administrator and Receptionist. Search links route Physician to `#/patients/view/<uuid>` and preserve `#/patients/edit/<uuid>` for the two management roles. The read-only route receives only the load operation. The application profile service checks `editPatients` before a PUT reaches the network or a demo update reaches the shared store. Spring Security has final authority over every API request. [V12 migration](../../backend/src/main/resources/db/migration/V12__physician_patient_view.sql) · [PR #278](https://github.com/HabibYazar/SoftwareEngineering321/pull/278)

The Administrator demo matrix affects only its synthetic data. US-18 permits Physician and Administrator to view clinical notes. Its current frontend journey remains in the Physician schedule and requires an encounter ID. The patient-scoped examination history API is still pending. [US-18 #138](https://github.com/HabibYazar/SoftwareEngineering321/issues/138) · [Sprint 3 integration matrix](../SPRINT3_FINAL_README.md#f-progress-and-verification-matrix)

Hash links, browser and app Back/Forward, Home, Refresh, and unsaved patient form protections use the shared navigation. Tokens are in memory. A current protected `401` clears its session, while `403` reports denial and retains it. A late response cannot clear a newer session. Tests cover each role’s links and routes, history, read-only markup and rejected writes in HTTP and demo modes. [Permission tests](../tests/permissions.test.mjs) · [Role and schedule tests](../tests/role-polish.test.mjs)
