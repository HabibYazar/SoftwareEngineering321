import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import react from '@vitejs/plugin-react'
import { createServer } from 'vite'
import { createAuthorizedRequest } from '../src/auth/authorizedRequest.ts'
import { refreshPermissions } from '../src/auth/currentSession.ts'
import { codesFor, hasPermission } from '../src/auth/permissions.ts'
import { canAccessRoute, homePath, listWorkflowRoutes, missingForRoute, patientEditPath, patientViewPath, workflowRoutes } from '../src/auth/routing.ts'
import { createAuthSession } from '../src/auth/session.ts'
import { roles } from '../src/auth/types.ts'
import { createAppHistory } from '../src/navigation/history.ts'
import { defaultRoleGrants, permissionCatalogue } from './fixtures/defaultRoleGrants.mjs'

// US-05: menü, sayfalardaki işlemler ve rotalar sunucunun verdiği güncel izin listesine uyar.
const vite = await createServer({
  configFile: false, envFile: false, envPrefix: [], plugins: [react()],
  server: { middlewareMode: true, hmr: false, ws: false, watch: null },
  optimizeDeps: { noDiscovery: true, include: [] },
})
after(() => vite.close())

const signal = new AbortController().signal
const patientId = '00000000-0000-4000-8000-000000000001'
const permissions = ['viewDoctors', 'registerPatients', 'searchPatients', 'viewPatientProfiles', 'editPatients', 'viewAuditLogs',
  'manageDemoStaff', 'manageDepartments', 'manageRolePermissions', 'manageAppointments', 'viewAppointments', 'bookAppointments',
  'cancelAppointments', 'rescheduleAppointments', 'checkInPatients', 'viewOwnSchedule', 'viewClinicalHistory',
  'editClinicalRecords', 'editClinicalNote', 'manageExaminations', 'manageWorkingHours', 'enterLabResults', 'requestLabTests',
  'viewLabResults', 'viewWardDemo', 'readWards', 'viewAdmissions', 'manageAdmissions', 'manageWardStatus',
  'completeBedCleaning', 'manageWardInventory', 'managePhysicianShifts', 'viewBedCapacity', 'viewFloorMap']
const paths = [...workflowRoutes.map(route => route.path), patientViewPath(patientId), patientEditPath(patientId)]
const login = role => ({ role, tokenType: 'Bearer', accessToken: 'synthetic-live-token', expiresAt: new Date(Date.now() + 60_000).toISOString() })
const without = (role, ...codes) => defaultRoleGrants[role].filter(code => !codes.includes(code))
const current = (role, granted) => Response.json({ username: 'synthetic.user', role, expiresAt: login(role).expiresAt, permissions: granted })

test('every frontend permission maps to codes that exist in the database catalogue', () => {
  for (const permission of permissions) {
    assert.ok(codesFor(permission).length > 0, permission)
    for (const code of codesFor(permission)) assert.ok(permissionCatalogue.includes(code), permission + ' → ' + code)
  }
})

test('the dashboard needs a sign-in only, because the server picks its sections by permission', () => {
  assert.deepEqual(codesFor('viewDashboard'), [])
  assert.equal(hasPermission('PatientCareAssistant', 'viewDashboard', []), true)
  assert.equal(hasPermission(null, 'viewDashboard', []), false)
})

// Başlangıç matrisi bugünkü menüyü aynen vermelidir; yeni davranış yalnızca matris değişince fark yaratır.
for (const role of roles) {
  test(role + ': the default database matrix gives exactly the existing menu, routes and page actions', () => {
    const granted = defaultRoleGrants[role]
    assert.deepEqual(listWorkflowRoutes(role, granted).map(route => route.path), listWorkflowRoutes(role).map(route => route.path))
    for (const permission of permissions) {
      assert.equal(hasPermission(role, permission, granted), hasPermission(role, permission), permission)
    }
    for (const path of paths) {
      assert.equal(canAccessRoute(path, role, granted), canAccessRoute(path, role), path)
      if (canAccessRoute(path, role, granted)) assert.deepEqual(missingForRoute(path, role, granted), [], path)
    }
  })
}

test('a granted permission adds its page and a revoked permission removes it without a new sign-in', () => {
  const nurse = defaultRoleGrants.Nurse
  assert.equal(canAccessRoute('/doctors', 'Nurse', nurse), false)
  assert.equal(canAccessRoute('/doctors', 'Nurse', [...nurse, 'DOCTOR_DIRECTORY_VIEW']), true)
  assert.ok(listWorkflowRoutes('Nurse', [...nurse, 'AUDIT_LOG_VIEW']).some(route => route.path === '/admin/audit-logs'))

  const reception = without('Receptionist', 'APPOINTMENT_CREATE', 'APPOINTMENT_VIEW', 'APPOINTMENT_CANCEL',
    'APPOINTMENT_RESCHEDULE', 'APPOINTMENT_CHECK_IN')
  assert.equal(canAccessRoute('/appointments', 'Receptionist', reception), false)
  // Tek bir işlem izni bile sayfayı açar; sayfa yalnızca o işlemi gösterir.
  assert.equal(canAccessRoute('/appointments', 'Receptionist', [...reception, 'APPOINTMENT_CANCEL']), true)

  // Administrator da sunucunun listesine uyar; liste yoksa (demo girişi) eski rol tablosu geçerlidir.
  assert.equal(canAccessRoute('/admin/audit-logs', 'Administrator', without('Administrator', 'AUDIT_LOG_VIEW')), false)
  assert.equal(canAccessRoute('/admin/audit-logs', 'Administrator'), true)
  assert.deepEqual(listWorkflowRoutes('PatientCareAssistant', []), [])
  assert.equal(canAccessRoute(homePath('PatientCareAssistant'), 'PatientCareAssistant', []), true)
})

test('a page whose own permission is granted names a missing dependency instead of failing', () => {
  const nurse = [...defaultRoleGrants.Nurse, 'DEPARTMENT_MANAGE']
  for (const path of ['/admin/working-hours', '/admin/physician-shifts']) {
    assert.equal(canAccessRoute(path, 'Nurse', nurse), true)
    assert.deepEqual(missingForRoute(path, 'Nurse', nurse), ['viewDoctors'])
    assert.deepEqual(missingForRoute(path, 'Nurse', [...nurse, 'DOCTOR_DIRECTORY_VIEW']), [])
  }
  const cleaner = [...defaultRoleGrants.CleaningStaff, 'WARD_MANAGE']
  assert.equal(canAccessRoute('/wards/management', 'CleaningStaff', cleaner), true)
  assert.deepEqual(missingForRoute('/wards/management', 'CleaningStaff', cleaner), [])
  // Profil düzenleme hem görüntüleme hem güncelleme izni ister.
  assert.equal(canAccessRoute(patientEditPath(patientId), 'Nurse', ['PATIENT_UPDATE']), false)
  assert.equal(canAccessRoute(patientEditPath(patientId), 'Nurse', ['PATIENT_UPDATE', 'PATIENT_VIEW']), true)
})

test('the sidebar shows a newly granted page and drops a revoked one', async () => {
  const { Sidebar } = await vite.ssrLoadModule('/src/components/Sidebar.tsx')
  const { MissingPermission } = await vite.ssrLoadModule('/src/components/MissingPermission.tsx')
  const hrefs = markup => Array.from(markup.matchAll(/href="#([^"]+)"/g), match => match[1])
  const menu = granted => hrefs(renderToStaticMarkup(createElement(Sidebar, { role: 'Nurse', granted, route: homePath('Nurse'), busy: false, onSignOut() {} })))
  const nurse = defaultRoleGrants.Nurse
  const wards = ['/wards/occupancy', '/wards/admissions', '/wards/management']
  assert.deepEqual(menu(nurse).slice(2), ['/beds/capacity', ...wards])
  assert.deepEqual(menu([...nurse, 'DOCTOR_DIRECTORY_VIEW']).slice(2), ['/beds/capacity', ...wards, '/doctors'])
  assert.deepEqual(menu(without('Nurse', 'BED_STATUS_MANAGE')).slice(2), ['/beds/capacity', '/wards/occupancy', '/wards/admissions'])
  assert.deepEqual(menu(without('Nurse', 'WARD_OCCUPANCY_VIEW')).slice(2), ['/wards/admissions', '/wards/management'])
  assert.deepEqual(menu([]).slice(2), [])
  const notice = renderToStaticMarkup(createElement(MissingPermission, { permissions: ['viewDoctors'], subject: 'Managing departments' }))
  assert.match(notice, /Managing departments also needs “List departments and doctors by department”\. Ask an administrator/)
})

test('changing permissions keeps the same session object and an in-flight 401 still ends that sign-in', async () => {
  const session = createAuthSession()
  const active = login('Nurse')
  session.update(active, '', defaultRoleGrants.Nurse)
  let changes = 0
  session.subscribe(() => changes++)
  session.setPermissions(active, [...defaultRoleGrants.Nurse])
  assert.equal(changes, 0, 'an identical list does not re-render the application')
  let respond
  const request = createAuthorizedRequest(session, 'viewWardDemo', () => new Promise(resolve => { respond = resolve }))
  const pending = request('/api/v1/wards')
  session.setPermissions(active, [...defaultRoleGrants.Nurse, 'DOCTOR_DIRECTORY_VIEW'])
  assert.equal(changes, 1)
  assert.equal(session.getSnapshot().session, active)
  assert.ok(session.getSnapshot().permissions.includes('DOCTOR_DIRECTORY_VIEW'))
  session.setPermissions(login('Nurse'), [])
  assert.ok(session.getSnapshot().permissions.length > 0, 'another sign-in cannot replace the list')
  respond(new Response(null, { status: 401 }))
  await pending
  assert.equal(session.getSnapshot().session, null)
  assert.equal(session.getSnapshot().permissions, undefined)
})

test('a revoked permission blocks the request locally and a server 403 asks for a fresh permission list', async () => {
  const session = createAuthSession()
  const active = login('Receptionist')
  session.update(active, '', defaultRoleGrants.Receptionist)
  let denied = 0
  const stop = session.onDenied(() => denied++)
  let calls = 0
  let status = 200
  const request = createAuthorizedRequest(session, 'viewDoctors', async () => { calls++; return new Response(null, { status }) })
  assert.equal((await request('/api/v1/staff')).status, 200)
  session.setPermissions(active, without('Receptionist', 'DOCTOR_DIRECTORY_VIEW'))
  assert.equal((await request('/api/v1/staff')).status, 403)
  assert.equal(calls, 1, 'no network request without the permission')
  session.setPermissions(active, defaultRoleGrants.Receptionist)
  status = 403
  assert.equal((await request('/api/v1/staff')).status, 403)
  assert.equal(denied, 1)
  assert.equal(session.getSnapshot().session, active, 'a 403 never signs the user out')
  stop()
})

test('refreshing reads GET /auth/session, applies a change, ends a revoked or re-roled token and keeps the list offline', async () => {
  const session = createAuthSession()
  const active = login('Nurse')
  session.update(active, '', defaultRoleGrants.Nurse)
  const seen = []
  await refreshPermissions(session, async (url, init) => {
    seen.push([url, init.headers.Authorization, init.cache, init.credentials])
    return current('Nurse', ['WARD_OCCUPANCY_VIEW'])
  })
  assert.deepEqual(seen, [['/api/v1/auth/session', 'Bearer synthetic-live-token', 'no-store', 'omit']])
  assert.deepEqual(session.getSnapshot().permissions, ['WARD_OCCUPANCY_VIEW'])
  await refreshPermissions(session, async () => { throw new TypeError('offline') })
  assert.deepEqual(session.getSnapshot().permissions, ['WARD_OCCUPANCY_VIEW'])
  await refreshPermissions(session, async () => new Response('<html></html>', { status: 502 }))
  assert.equal(session.getSnapshot().session, active)
  await refreshPermissions(session, async () => current('Receptionist', defaultRoleGrants.Receptionist))
  assert.equal(session.getSnapshot().session, null)

  session.update(active, '', defaultRoleGrants.Nurse)
  await refreshPermissions(session, async () => new Response(null, { status: 401 }))
  assert.equal(session.getSnapshot().session, null)
  assert.match(session.getSnapshot().notice, /expired/)

  // Demo oturumu sunucuya hiç gitmez.
  const synthetic = createAuthSession(null, true)
  synthetic.update(login('Nurse'))
  await refreshPermissions(synthetic, async () => assert.fail('A demo session reached the server'))
})

test('the open page leaves at once when its permission is revoked, without asking to confirm', () => {
  let index = 0
  const entries = [{ path: '/wards/management', state: undefined }]
  const browser = {
    read: () => entries[index],
    replace: (path, state) => { entries[index] = { path, state } },
    push: (path, state) => { entries.splice(++index, Infinity, { path, state }) },
    go: delta => { index += delta },
  }
  let asked = 0
  const nav = createAppHistory(browser, () => { asked++; return false })
  assert.equal(nav.sync('Nurse', defaultRoleGrants.Nurse).path, '/wards/management')
  assert.equal(nav.sync('Nurse', [...defaultRoleGrants.Nurse, 'DOCTOR_DIRECTORY_VIEW']).path, '/wards/management')
  assert.equal(nav.sync('Nurse', without('Nurse', 'BED_STATUS_MANAGE')).path, homePath('Nurse'))
  assert.equal(entries[index].path, homePath('Nurse'))
  assert.equal(asked, 0)
  // Yeni izin, aynı oturumda yeni sayfaya gitmeyi hemen mümkün kılar.
  assert.equal(nav.navigate('/doctors').path, homePath('Nurse'))
  nav.sync('Nurse', [...defaultRoleGrants.Nurse, 'DOCTOR_DIRECTORY_VIEW'])
  assert.equal(nav.navigate('/doctors', true).path, '/doctors')
})

test('service clients created at sign-in follow later permission changes on every request', async t => {
  const { createSprintServiceFactory } = await vite.ssrLoadModule('/src/sprintWorkflows/service.ts')
  const calls = []
  t.mock.method(globalThis, 'fetch', async url => { calls.push(url); return Response.json([]) })
  const session = createAuthSession()
  const active = login('Physician')
  session.update(active, '', defaultRoleGrants.Physician)
  const { appointments, wardInventory } = (await createSprintServiceFactory(session))()
  assert.deepEqual(await appointments.schedule({}, signal), [])
  session.setPermissions(active, without('Physician', 'APPOINTMENT_VIEW_OWN'))
  await assert.rejects(appointments.schedule({}, signal), { code: '403' })
  session.setPermissions(active, [...without('Physician', 'APPOINTMENT_VIEW_OWN'), 'APPOINTMENT_VIEW'])
  assert.deepEqual(await appointments.schedule({ clinicianId: patientId }, signal), [])
  // Koğuş yönetimi izni sonradan verilince kapalı koğuşlar da istenir.
  await wardInventory.list(signal)
  session.setPermissions(active, [...defaultRoleGrants.Physician, 'WARD_MANAGE'])
  await wardInventory.list(signal)
  assert.deepEqual(calls, ['/api/v1/appointments', '/api/v1/appointments?clinicianId=' + patientId,
    '/api/v1/wards', '/api/v1/wards?includeClosed=true'])
})

test('appointment, admission and ward pages show only the actions the role currently holds', async () => {
  const { AppointmentsPage, AppointmentRowActions, describeAppointmentAccess } = await vite.ssrLoadModule('/src/appointments/AppointmentsPage.tsx')
  const { AdmissionsPage } = await vite.ssrLoadModule('/src/admissions/AdmissionsPage.tsx')
  const { WardInventoryPage } = await vite.ssrLoadModule('/src/wards/WardInventoryPage.tsx')
  const all = { view: true, book: true, cancel: true, reschedule: true, checkIn: true, findPatients: true }
  assert.equal(describeAppointmentAccess(all), 'Book, cancel, reschedule or check in a patient.')
  assert.equal(describeAppointmentAccess({ ...all, checkIn: false }), 'Book, cancel or reschedule appointments.')
  assert.equal(describeAppointmentAccess({ ...all, book: false, cancel: false, reschedule: false }), 'Check in a patient.')
  assert.equal(describeAppointmentAccess({ ...all, book: false, cancel: false, reschedule: false, checkIn: false }),
    'Review the appointments of a doctor.')

  const service = { departments: async () => [], clinicians: async () => [], schedule: async () => [], available: async () => [],
    patients: async () => [], book: async () => assert.fail(), cancel: async () => assert.fail(), move: async () => assert.fail() }
  const page = access => renderToStaticMarkup(createElement(AppointmentsPage, { service, examinations: null, demo: false, access }))
  const cancelOnly = page({ view: false, book: false, cancel: true, reschedule: false, checkIn: false, findPatients: true })
  assert.doesNotMatch(cancelOnly, /Book an Appointment|Book appointment|Select a doctor and date to view appointments/)
  assert.match(cancelOnly, /Selecting an existing appointment also needs “View any physician(?:'|&#x27;)s daily appointments”/)
  assert.match(page({ ...all, findPatients: false }), /Booking an appointment also needs “View patient information”/)
  assert.match(page(all), /Book an Appointment/)
  // Backend'de geliş kaydı yoksa sayfa bu işlemi vaat etmez.
  assert.doesNotMatch(page(all), /check in/i)
  const rows = renderToStaticMarkup(createElement(AppointmentRowActions, { status: 'SCHEDULED', busy: false, onReschedule() {} }))
  assert.match(rows, /Reschedule/)
  assert.doesNotMatch(rows, /Cancel/)
  assert.doesNotMatch(renderToStaticMarkup(createElement(AppointmentRowActions, { status: 'SCHEDULED', busy: false })), /<button/)

  const admissions = { list: async () => [], availableBeds: async () => [], patients: async () => [], admit: async () => assert.fail(),
    discharge: async () => assert.fail() }
  const admit = renderToStaticMarkup(createElement(AdmissionsPage, { service: admissions, demo: false, canManage: true, canViewBeds: false }))
  assert.match(admit, /Admitting a patient also needs “View wards and bed occupancy”/)
  assert.doesNotMatch(admit, /Admit a Patient/)
  assert.match(renderToStaticMarkup(createElement(AdmissionsPage, { service: admissions, demo: false, canManage: true })), /Admit a Patient/)
  assert.doesNotMatch(renderToStaticMarkup(createElement(WardInventoryPage, { demo: false, canManage: true, canChangeStatus: false })),
    /Change bed status/)
})

test('staff management loads and shows only the sections whose permission the role holds', async () => {
  const { HttpStaffManagementPage } = await vite.ssrLoadModule('/src/admin/staff/HttpStaffManagementPage.tsx')
  const requested = []
  const service = new Proxy({}, { get: (_target, name) => async () => { requested.push(name); return [] } })
  const render = (...allowed) => renderToStaticMarkup(createElement(HttpStaffManagementPage, {
    service, username: 'synthetic.user', refreshVersion: 0, can: permission => allowed.includes(permission), canRename: false,
  }))
  const matrixOnly = render('manageRolePermissions')
  assert.match(matrixOnly, /Loading role permissions/)
  assert.doesNotMatch(matrixOnly, /Loading staff accounts|Loading departments|Add staff|aria-label="View"/)
  assert.match(render('manageDepartments'), /Managing departments also needs “List departments and doctors by department”/)
  const everything = render('manageDemoStaff', 'manageDepartments', 'manageRolePermissions', 'viewDoctors')
  assert.match(everything, /Loading staff accounts/)
  assert.match(everything, /Add staff/)
  assert.match(everything, /Staff<\/button>.*Departments<\/button>.*Role Permissions<\/button>/)
  assert.doesNotMatch(render('manageDemoStaff', 'viewDoctors'), /Role Permissions|Departments<\/button>/)
  assert.deepEqual(requested, [], 'server rendering starts no request')
})
