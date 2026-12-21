import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import react from '@vitejs/plugin-react'
import { createServer } from 'vite'
import { createHttpAppointmentService } from '../src/appointments/httpAppointmentService.ts'
import { createAuthorizedRequest } from '../src/auth/authorizedRequest.ts'
import { canAccessRoute, homePath, listWorkflowRoutes, patientEditPath, patientSearchPath, patientViewPath, readPatientProfilePath } from '../src/auth/routing.ts'
import { createAuthSession } from '../src/auth/session.ts'
import { roles } from '../src/auth/types.ts'
import { emptyHistory } from '../src/clinicalRecords/model.ts'
import { createHttpPatientSearchService } from '../src/patients/search/httpSearchService.ts'
import { createMockSprintServices } from '../src/sprintWorkflows/mockSprintServices.ts'

const viteConfig = {
  cacheDir: 'node_modules/.vite-role-polish',
  configFile: false, envFile: false, plugins: [react()],
  server: { middlewareMode: true, hmr: false, ws: false, watch: null },
  optimizeDeps: { noDiscovery: true, include: [] },
}
const vite = await createServer({ ...viteConfig, envPrefix: [] })
after(() => vite.close())

const patient = {
  id: '00000000-0000-4000-8000-000000000001', nationalId: '00000000001',
  firstName: 'Avery', lastName: 'Demo', dateOfBirth: '2000-02-29', gender: 'Synthetic legacy value',
  phone: '+44 7700 900123', address: 'Synthetic example address', conditionLevel: 'MILD',
  relativeInformation: { fullName: 'Synthetic Contact', phone: '+1 (202) 555-0100', relationship: 'Sibling' },
}
const token = 'synthetic-profile-token'
function sessionFor(role) {
  const session = createAuthSession()
  session.update({ role, accessToken: token, tokenType: 'Bearer', expiresAt: new Date(Date.now() + 60_000).toISOString() })
  return session
}

test('only patient viewing roles can open a profile URL and only management roles retain the edit link', async () => {
  const { PatientResultList } = await vite.ssrLoadModule('/src/patients/search/PatientResultList.tsx')
  const view = patientViewPath(patient.id)
  const edit = patientEditPath(patient.id)
  assert.deepEqual(readPatientProfilePath(view), { mode: 'view', id: patient.id })
  assert.deepEqual(readPatientProfilePath(view + '/extra'), { mode: 'view', id: null })

  for (const role of [null, ...roles]) {
    const canEdit = role === 'Administrator' || role === 'Receptionist'
    assert.equal(canAccessRoute(edit, role), canEdit)
    assert.equal(canAccessRoute('/patients/register', role), canEdit)
    assert.equal(canAccessRoute(view, role), canEdit || role === 'Physician' || role === 'Doctor')
    const markup = renderToStaticMarkup(createElement(PatientResultList, { role, patients: [patient] }))
    if (canEdit) {
      assert.ok(markup.includes('href="#' + edit + '"'))
      assert.match(markup, /Edit profile: Avery Demo/)
      assert.doesNotMatch(markup, /View profile/)
      assert.equal(markup.includes('href="#' + view + '"'), role === 'Administrator')
    } else if (role === 'Physician' || role === 'Doctor') {
      assert.ok(markup.includes('href="#' + view + '"'))
      assert.match(markup, /View profile: Avery Demo/)
      assert.doesNotMatch(markup, /Edit profile/)
    } else {
      assert.doesNotMatch(markup, /<a\b/)
    }
  }
})

test('HTTP-mode screens without APIs retain the authorized layout and visibly disable mutations', async () => {
  const { AdmissionsPage } = await vite.ssrLoadModule('/src/admissions/AdmissionsPage.tsx')
  const { LaboratoryPage } = await vite.ssrLoadModule('/src/laboratory/LaboratoryPages.tsx')
  const { WardInventoryPage, BedCleaningPage } = await vite.ssrLoadModule('/src/wards/WardInventoryPage.tsx')
  const { PhysicianShiftsPage } = await vite.ssrLoadModule('/src/admin/shifts/PhysicianShiftsPage.tsx')
  const markup = (Component, properties = {}) => renderToStaticMarkup(createElement(Component, { demo: false, ...properties }))
  const admissions = markup(AdmissionsPage, { service: null, canManage: true })
  assert.match(admissions, /Current admissions/)
  assert.match(admissions, /<button[^>]+disabled[^>]*>Admit patient/)
  assert.match(admissions, /<button[^>]+disabled[^>]*>Discharge patient/)
  assert.doesNotMatch(markup(AdmissionsPage, { service: null, canManage: false }), /Admit patient|Discharge patient/)
  for (const [Component, name] of [
    [WardInventoryPage, 'Change bed status'],
    [BedCleaningPage, 'Mark as available'], [PhysicianShiftsPage, 'Add shift'],
  ]) {
    assert.match(markup(Component), new RegExp('<button[^>]+disabled[^>]*>' + name))
  }
})

test('a disconnected laboratory shows one explanation and only pages the role can open', async () => {
  const { LaboratoryPage, UnavailableExaminationLaboratory } = await vite.ssrLoadModule('/src/laboratory/LaboratoryPages.tsx')
  const page = role => renderToStaticMarkup(createElement(LaboratoryPage, { service: null, demo: false, role }))
  for (const role of roles) {
    const markup = page(role)
    assert.equal(markup.match(/not connected yet/g).length, 1)
    assert.doesNotMatch(markup, /<(table|form|input|button|select)\b|role="alert"/)
    const links = Array.from(markup.matchAll(/href="#([^"]+)"/g), match => match[1])
    const allowed = listWorkflowRoutes(role).map(route => route.path)
    assert.ok(links.every(link => allowed.includes(link)), role)
  }
  assert.match(page('Administrator'), /href="#\/patients\/search"/)
  assert.doesNotMatch(page('LabTechnician'), /patients\/search/)
  assert.doesNotMatch(renderToStaticMarkup(createElement(UnavailableExaminationLaboratory)), /<(button|select)\b/)
})

test('a connected laboratory still lists real orders without the unavailable message', async () => {
  const { LaboratoryPage } = await vite.ssrLoadModule('/src/laboratory/LaboratoryPages.tsx')
  const service = { worklist: async () => [] }
  const markup = renderToStaticMarkup(createElement(LaboratoryPage, { service, demo: false, role: 'LabTechnician' }))
  assert.match(markup, /Loading laboratory requests/)
  assert.doesNotMatch(markup, /not connected yet|unavailable/i)
})

test('Physician sidebar and dashboard expose the schedule, patient search and approved ward workflows', async () => {
  const { Sidebar } = await vite.ssrLoadModule('/src/components/Sidebar.tsx')
  const { WorkspacePage } = await vite.ssrLoadModule('/src/pages/WorkspacePage.tsx')
  const role = 'Physician'
  const sidebar = renderToStaticMarkup(createElement(Sidebar, { role, route: patientViewPath(patient.id), busy: false, onSignOut() {} }))
  const dashboard = renderToStaticMarkup(createElement(WorkspacePage, { role }))
  const hrefs = markup => Array.from(markup.matchAll(/href="#([^"]+)"/g), match => match[1])
  const workflows = [patientSearchPath, '/schedule/today', '/wards/occupancy', '/wards/admissions']
  assert.deepEqual(hrefs(sidebar), ['/home/Physician', '/home/Physician', ...workflows])
  assert.deepEqual(hrefs(dashboard), workflows)
  assert.match(sidebar, /href="#\/patients\/search" aria-current="location"/)

  for (const memberRole of roles) {
    const home = homePath(memberRole)
    const tools = listWorkflowRoutes(memberRole).map(({ path }) => path)
    const menu = renderToStaticMarkup(createElement(Sidebar, { role: memberRole, route: home, busy: false, onSignOut() {} }))
    const workspace = renderToStaticMarkup(createElement(WorkspacePage, { role: memberRole }))
    assert.deepEqual(hrefs(menu).slice(0, 2), [home, home])
    assert.deepEqual(hrefs(menu).slice(2).sort(), [...tools].sort())
    assert.deepEqual(hrefs(workspace), hrefs(menu).slice(2))
    if (memberRole === 'Administrator') {
      for (const group of ['Patients and care', 'Laboratory', 'Inpatient care', 'Staff and oversight']) {
        assert.ok(menu.includes('role="group" aria-label="' + group + '"'))
      }
    }
    if (memberRole === 'PatientCareAssistant') {
      assert.match(workspace, /No tools available/)
    }
  }
  const guestMenu = renderToStaticMarkup(createElement(Sidebar, { role: null, route: '/login', busy: false, onSignOut() {} }))
  assert.deepEqual(hrefs(guestMenu), ['/login', '/login'])
})

test('Physician search and profile use GET and display the original record without editable controls', async () => {
  const { createPatientProfileService } = await vite.ssrLoadModule('/src/patients/profile/service.ts')
  const { ReadOnlyPatientDetails } = await vite.ssrLoadModule('/src/patients/profile/PatientProfilePage.tsx')
  const session = sessionFor('Physician')
  const calls = []
  const request = async (url, init) => {
    assert.equal(init.headers.get('Authorization'), 'Bearer ' + token)
    assert.equal(init.body, undefined)
    calls.push([init.method ?? 'GET', url])
    return Response.json(url.includes('?') ? [patient] : patient)
  }
  const search = createHttpPatientSearchService(createAuthorizedRequest(session, 'searchPatients', request))
  const profiles = await createPatientProfileService(session, request)
  const [match] = await search.search({ mode: 'name', value: 'Avery' }, token)
  const loaded = await profiles.load(match.id, token)
  const markup = renderToStaticMarkup(createElement(ReadOnlyPatientDetails, { patient: loaded }))
  assert.match(markup, /Read-only profile/)
  // Ekranda Türkiye biçimi, makine okunur özniteliğinde ISO tarih bulunur.
  assert.match(markup, /<time dateTime="2000-02-29">29\.02\.2000<\/time>/i)
  assert.ok(markup.includes('+44 7700 900123'))
  // Kayıtlı numara aynı kalır; salt okunur ekranda uluslararası biçimde ve ülke bayrağıyla gösterilir.
  assert.match(markup, /<span class="phone-flag flag:US" aria-hidden="true"><\/span><bdi>\+1 202 555 0100<\/bdi>/)
  // Numaralandırma kurallarına uymayan kayıtlı değer olduğu gibi ve bayraksız gösterilir.
  assert.ok(markup.includes('<span class="profile-phone"><bdi>+44 7700 900123</bdi></span>'))
  assert.match(markup, /Synthetic Contact/)
  assert.match(markup, /Synthetic legacy value/)
  assert.match(markup, /Synthetic example address/)
  assert.match(markup, /href="#\/patients\/search"[^>]*>Back to search/)
  assert.doesNotMatch(markup, /<(form|input|textarea|select|button)\b|aria-invalid|Save changes/)

  await assert.rejects(profiles.update(patient.id, { ...patient, firstName: 'Edited' }, token), { code: 'forbidden' })
  assert.deepEqual(calls, [['GET', '/api/v1/patients?name=Avery'], ['GET', '/api/v1/patients/' + patient.id]])
})

test('profile application service protects writes by current role and preserves HTTP 401 and 403 handling', async () => {
  const { createPatientProfileService } = await vite.ssrLoadModule('/src/patients/profile/service.ts')
  const session = sessionFor('Physician')
  let status = 403
  const methods = []
  const profiles = await createPatientProfileService(session, async (_url, init) => {
    methods.push(init.method)
    return status === 200 ? Response.json(patient) : new Response('Synthetic private detail', { status })
  })
  await assert.rejects(profiles.load(patient.id, token), { code: 'forbidden' })
  assert.equal(session.getSnapshot().session.role, 'Physician')
  status = 401
  await assert.rejects(profiles.load(patient.id, token), { code: 'unauthorized' })
  assert.equal(session.getSnapshot().session, null)

  status = 200
  for (const role of ['Administrator', 'Receptionist']) {
    session.update(sessionFor(role).getSnapshot().session)
    assert.deepEqual(await profiles.load(patient.id, token), patient)
    assert.deepEqual(await profiles.update(patient.id, patient, token), patient)
  }
  for (const role of ['Nurse', 'PatientCareAssistant', 'LabTechnician', 'CleaningStaff']) {
    session.update(sessionFor(role).getSnapshot().session)
    await assert.rejects(profiles.load(patient.id, token), { code: 'forbidden' })
    await assert.rejects(profiles.update(patient.id, patient, token), { code: 'forbidden' })
  }
  assert.deepEqual(methods, ['GET', 'GET', 'GET', 'PUT', 'GET', 'PUT'])
})

test('development profile wiring permits a Physician to read the shared demo store and rejects writes', async t => {
  for (const key of ['VITE_PATIENT_PROFILE_MOCK', 'VITE_AUTH_MOCK']) {
    const original = process.env[key]
    t.after(() => {
      if (original === undefined) delete process.env[key]
      else process.env[key] = original
    })
    process.env[key] = 'true'
  }
  const demoVite = await createServer(viteConfig)
  t.after(() => demoVite.close())
  const { createPatientProfileService, patientProfileMockEnabled } = await demoVite.ssrLoadModule('/src/patients/profile/service.ts')
  assert.equal(patientProfileMockEnabled, true)
  const session = sessionFor('Physician')
  const profiles = await createPatientProfileService(session, async () => assert.fail('Demo profile reached HTTP'))
  const loaded = await profiles.load(patient.id, token)
  assert.equal(loaded.firstName, 'Avery')
  await assert.rejects(profiles.update(patient.id, { ...loaded, firstName: 'Edited' }, token), { code: 'forbidden' })
  assert.deepEqual(await profiles.load(patient.id, token), loaded)
})

test('Physician clinical reads and writes remain available independently of demographic editing', async t => {
  const { createSprintServiceFactory } = await vite.ssrLoadModule('/src/sprintWorkflows/service.ts')
  const encounterId = '00000000-0000-4000-8000-000000000002'
  const history = { ...emptyHistory(patient.id), version: 1, hasAllergies: true,
    allergies: [{ type: 'FOOD', substance: 'Synthetic allergen' }] }
  const note = { encounterId, patientId: patient.id, complaint: 'Synthetic complaint', findings: 'Synthetic findings',
    diagnosis: 'Synthetic diagnosis', editable: true, updatedAt: '2026-12-02T06:00:00Z' }
  const calls = []
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(init.headers.get('Authorization'), 'Bearer ' + token)
    calls.push([init.method ?? 'GET', url])
    if (url.endsWith('/medical-history')) return Response.json(history)
    if (url.endsWith('/clinical-note')) return Response.json(note)
    return Response.json([])
  })
  const session = sessionFor('Physician')
  const createServices = await createSprintServiceFactory(session)
  const { clinical, appointments } = createServices()
  const signal = new AbortController().signal
  assert.deepEqual(await clinical.history(patient.id, signal), history)
  assert.deepEqual(await clinical.medications(patient.id, signal), [])
  assert.deepEqual(await clinical.reports(patient.id, signal), [])
  assert.deepEqual(await clinical.note(encounterId, patient.id, signal), note)
  const { complaint, findings, diagnosis } = note
  assert.deepEqual(await clinical.saveNote(encounterId, patient.id, { complaint, findings, diagnosis }), note)
  assert.deepEqual(await appointments.schedule({}, signal), [])

  session.update(sessionFor('Receptionist').getSnapshot().session)
  await assert.rejects(createServices().clinical.history(patient.id, signal), { code: '403' })
  const base = '/api/v1/patients/' + patient.id
  const notePath = '/api/v1/encounters/' + encounterId + '/clinical-note'
  assert.deepEqual(calls, [['GET', base + '/medical-history'], ['GET', base + '/medications'],
    ['GET', base + '/reports'], ['GET', notePath], ['PUT', notePath], ['GET', '/api/v1/appointments']])
})

test('physician HTTP schedule renders chronological timeline entries and highlights cancellations only', async () => {
  const { ScheduleTable } = await vite.ssrLoadModule('/src/examinations/PhysicianSchedulePage.tsx')
  const rows = [
    ['09:00', '09:15', 'SCHEDULED', 'Synthetic Scheduled'],
    ['09:30', '09:45', 'CANCELLED', 'Synthetic Cancelled'],
    ['10:00', '10:15', 'IN_EXAMINATION', 'Synthetic In Progress'],
    ['10:30', '10:45', 'COMPLETED', 'Synthetic Completed'],
  ].map(([start, end, status, patientName], index) => ({
    id: '00000000-0000-4000-8000-00000000002' + index, clinicianId: patient.id, patientId: patient.id,
    patientName, clinicianName: 'Synthetic Physician', status,
    startsAt: '2026-12-02T' + start + ':00+03:00', endsAt: '2026-12-02T' + end + ':00+03:00',
  }))
  const request = createAuthorizedRequest(sessionFor('Physician'), 'viewOwnSchedule', async (url, init) => {
    assert.equal(url, '/api/v1/appointments')
    assert.equal(init.method ?? 'GET', 'GET')
    return Response.json(rows.toReversed())
  })
  const service = createHttpAppointmentService(request, {})
  const schedule = await service.schedule({}, new AbortController().signal)
  assert.deepEqual(schedule.map(row => row.status), rows.map(row => row.status))
  const markup = renderToStaticMarkup(createElement(ScheduleTable, { rows: schedule, busy: false, onSelect() {} }))
  const bodyRows = Array.from(markup.match(/<ol[^>]*>(.*)<\/ol>/)[1].matchAll(/<li[^>]*>.*?<\/li>/g), match => match[0])
  assert.equal(bodyRows.length, rows.length)
  for (const [index, label] of ['Scheduled', 'Cancelled', 'In examination', 'Completed'].entries()) {
    assert.ok(bodyRows[index].includes(rows[index].patientName))
    assert.ok(bodyRows[index].includes(rows[index].startsAt))
    assert.match(bodyRows[index], /Open record/)
    if (label === 'Cancelled') {
      assert.match(bodyRows[index], /^<li class="physician-schedule-cancelled">/)
      assert.match(bodyRows[index], /<span class="status-chip">Cancelled<\/span>/)
    } else {
      assert.ok(bodyRows[index].startsWith('<li>'))
      assert.ok(bodyRows[index].includes('<span class="muted">' + label + '</span>'))
    }
  }
})

test('cancelled appointments stay in the logged-in physician demo schedule and cannot transition', async () => {
  const { ExaminationActionButton } = await vite.ssrLoadModule('/src/examinations/PhysicianSchedulePage.tsx')
  let role = 'Receptionist'
  const { appointments, examinations } = createMockSprintServices(() => role, () => new Date('2026-12-02T08:00:00+03:00'))
  const signal = new AbortController().signal
  const [ownDoctor] = await appointments.clinicians('Cardiology', signal)
  const [otherDoctor] = await appointments.clinicians('Pediatrics', signal)
  const [otherAppointment] = await appointments.schedule({ clinicianId: otherDoctor.id, date: '2026-12-02' }, signal)
  const [original] = await appointments.schedule({ clinicianId: ownDoctor.id, date: '2026-12-02' }, signal)
  await appointments.cancel(original.id)
  role = 'Physician'
  const ownSchedule = await appointments.schedule({}, signal)
  assert.deepEqual(ownSchedule.map(row => [row.id, row.clinicianId, row.status]), [[original.id, ownDoctor.id, 'CANCELLED']])
  assert.ok(!ownSchedule.some(row => row.id === otherAppointment.id))
  await assert.rejects(examinations.start(original.id), { code: 'APPOINTMENT_STATE_CONFLICT' })
  await assert.rejects(examinations.complete(original.id), { code: 'APPOINTMENT_STATE_CONFLICT' })

  function action(status) {
    return renderToStaticMarkup(createElement(ExaminationActionButton, { status, busy: false, onClick() {} }))
  }
  assert.equal(action('CANCELLED'), '')
  assert.equal(action('COMPLETED'), '')
  assert.match(action('SCHEDULED'), /<button[^>]*>Start examination<\/button>/)
  assert.match(action('WAITING'), /<button[^>]*>Start examination<\/button>/)
  assert.match(action('IN_EXAMINATION'), /<button[^>]*>Complete examination<\/button>/)
})
