import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import react from '@vitejs/plugin-react'
import { createServer } from 'vite'
import { createAuthSession } from '../src/auth/session.ts'
import { hasPermission } from '../src/auth/permissions.ts'
import { canAccessRoute, patientEditPath, patientViewPath, physicianSchedulePath } from '../src/auth/routing.ts'
import { createHttpClinicalRecordsService } from '../src/clinicalRecords/httpClinicalRecordsService.ts'
import { isClinicalNoteEditable } from '../src/clinicalRecords/model.ts'
import { validateNote } from '../src/clinicalRecords/validation.ts'
import { createHttpEncounterService, recoverEncounter } from '../src/examinations/httpEncounterService.ts'
import { workflowFieldMessage } from '../src/sprintWorkflows/http.ts'
import { createMockSprintServices } from '../src/sprintWorkflows/mockSprintServices.ts'
import { sprintMode } from '../src/sprintWorkflows/mode.ts'

const vite = await createServer({
  configFile: false, envFile: false, envPrefix: [], plugins: [react()],
  server: { middlewareMode: true, hmr: false, ws: false, watch: null },
  optimizeDeps: { noDiscovery: true, include: [] },
})
after(() => vite.close())

const uuid = value => '00000000-0000-4000-8000-' + String(value).padStart(12, '0')
const [appointmentId, patientId, physicianId, encounterId] = [1, 2, 3, 4].map(uuid)
const signal = new AbortController().signal
const row = {
  id: appointmentId, patientId, clinicianId: physicianId, status: 'SCHEDULED',
  patientName: 'Synthetic patient', clinicianName: 'Synthetic physician',
  startsAt: '2026-12-11T10:00:00+03:00', endsAt: '2026-12-11T10:15:00+03:00',
}
const active = { id: encounterId, appointmentId, patientId, physicianId, status: 'IN_EXAMINATION', startedAt: '2026-12-11T07:00:00Z' }
const completed = { ...active, status: 'COMPLETED', completedAt: '2026-12-11T07:10:00Z' }
const input = { complaint: 'Synthetic complaint', findings: 'Synthetic findings', diagnosis: 'Synthetic diagnosis', icd10Code: 'R51' }
const note = { ...input, encounterId, patientId, editable: true, updatedAt: '2026-12-11T07:04:00Z' }
const readPath = '/api/v1/patients/' + patientId + '/examinations'
const notePath = '/api/v1/encounters/' + encounterId + '/clinical-note'

function summary({ id, ...encounter }, overrides = {}) {
  return { ...encounter, encounterId: id, physicianName: row.clinicianName, hasClinicalNote: false, ...overrides }
}

function problem(status, code, errors) {
  return Response.json({ status, code, errors, detail: 'Sensitive backend detail' }, { status })
}

test('starts using the appointment ID and completes using the encounter ID and exact request bodies', async () => {
  const calls = []
  const request = async (url, options) => {
    calls.push([options.method, url, JSON.parse(options.body)])
    return options.method === 'POST' ? Response.json(active, { status: 201 }) : Response.json(completed)
  }
  const service = createHttpEncounterService(request, request)
  const started = await service.start(row, signal)
  assert.deepEqual(started, { ...row, status: 'IN_EXAMINATION', encounterId })
  assert.deepEqual(await service.complete(started, signal), { ...started, status: 'COMPLETED' })
  assert.deepEqual(calls, [
    ['POST', '/api/v1/encounters', { appointmentId }],
    ['PATCH', '/api/v1/encounters/' + encounterId, { status: 'COMPLETED' }],
  ])
})

test('rejects demo IDs, identity aliases and invalid lifecycle actions before a request', async () => {
  const calls = []
  const request = async (...args) => { calls.push(args); return Response.json(active) }
  const service = createHttpEncounterService(request, request)
  for (const id of ['demo-appointment', '../appointment', '']) {
    await assert.rejects(service.start({ ...row, id }, signal), /valid server record/)
    await assert.rejects(service.previous(id, signal), /valid server record/)
  }
  for (const id of ['demo-encounter', undefined, appointmentId, patientId, physicianId]) {
    await assert.rejects(service.complete({ ...row, status: 'IN_EXAMINATION', encounterId: id }, signal), /valid/)
  }
  // #361: a checked-in (WAITING) appointment can be started since the backend accepts WAITING -> IN_EXAMINATION (V27).
  for (const status of ['CANCELLED', 'NO_SHOW', 'IN_EXAMINATION', 'COMPLETED']) {
    await assert.rejects(service.start({ ...row, status }, signal), { code: 'ENCOUNTER_STATE_CONFLICT' })
  }
  for (const status of ['SCHEDULED', 'CANCELLED', 'COMPLETED']) {
    await assert.rejects(service.complete({ ...row, status, encounterId }, signal), { code: 'ENCOUNTER_STATE_CONFLICT' })
  }
  await assert.rejects(createHttpClinicalRecordsService(request).note(patientId, patientId, signal), /valid examination/)
  assert.deepEqual(calls, [])
})

test('rejects mismatched transition responses before trusting an encounter ID', async () => {
  for (const response of [
    { ...active, patientId: uuid(10) }, { ...active, physicianId: uuid(11) }, { ...active, appointmentId: uuid(12) },
    { ...active, id: appointmentId }, { ...active, startedAt: 'invalid' }, completed,
  ]) {
    const service = createHttpEncounterService(async () => Response.json(response), async () => Response.json([]))
    await assert.rejects(service.start(row, signal), { code: 'response' })
  }
  const service = createHttpEncounterService(async () => Response.json({ ...completed, id: uuid(10) }), async () => Response.json([]))
  await assert.rejects(service.complete({ ...row, status: 'IN_EXAMINATION', encounterId }, signal), { code: 'response' })
})

test('a new service recovers only the exact appointment, patient and physician even with newer examinations', async () => {
  const other = summary(completed, { encounterId: uuid(10), appointmentId: uuid(11), startedAt: '2026-12-11T08:00:00Z',
    completedAt: '2026-12-11T08:10:00Z', hasClinicalNote: true, note: { complaint: 'Unexpected extra field' } })
  const raw = [summary(active), other]
  const request = async (url, options) => {
    assert.equal(options.method, undefined)
    assert.equal(url, readPath)
    return Response.json(raw)
  }
  const original = createHttpEncounterService(request, request)
  const reopened = createHttpEncounterService(request, request)
  assert.notEqual(original, reopened)
  const rows = await reopened.previous(patientId, signal)
  assert.deepEqual(rows.map(entry => entry.id), [other.encounterId, encounterId])
  assert.deepEqual(rows[0], {
    id: other.encounterId, date: other.startedAt, completedAt: other.completedAt, appointmentId: other.appointmentId,
    patientId, physicianId, status: 'COMPLETED', clinicianName: row.clinicianName, hasClinicalNote: true, diagnosis: undefined, icd10Code: undefined,
  })
  assert.equal(recoverEncounter({ ...row, status: 'IN_EXAMINATION' }, rows)?.encounterId, encounterId)
  assert.equal(recoverEncounter({ ...row, clinicianId: uuid(99) }, rows), undefined)
  assert.equal(recoverEncounter({ ...row, patientId: uuid(99) }, rows), undefined)
  assert.equal(recoverEncounter({ ...row, status: 'COMPLETED' }, rows), undefined)
  assert.equal(recoverEncounter({ ...row, status: 'CANCELLED' }, rows), undefined)
  assert.equal(recoverEncounter(row, [rows[0]]), undefined)
  assert.equal(recoverEncounter(row, [...rows, { ...rows[1], id: uuid(99) }]), undefined)
})

test('conflicting and uncertain starts consult history with the correct patient and do not retry the POST', async () => {
  for (const unavailable of [
    () => problem(409, 'ENCOUNTER_STATE_CONFLICT'),
    () => { throw new Error('Connection dropped after commit') },
  ]) {
    const calls = []
    const service = createHttpEncounterService(async url => {
      calls.push(url)
      return unavailable()
    }, async url => {
      calls.push(url)
      return Response.json([summary(active)])
    })
    assert.equal((await service.start(row, signal)).encounterId, encounterId)
    assert.deepEqual(calls, ['/api/v1/encounters', readPath])
  }
})

test('uncertain starts with no valid match fail safely and forbidden starts do not read history', async () => {
  let reads = 0
  const read = async () => {
    reads++
    return Response.json([summary(active, { appointmentId: uuid(99) })])
  }
  await assert.rejects(createHttpEncounterService(async () => { throw new Error('private network error') }, read).start(row, signal),
    { code: 'network', message: 'Unable to reach the server. Check your connection and try again.' })
  await assert.rejects(createHttpEncounterService(async () => problem(409, 'ENCOUNTER_STATE_CONFLICT'), read).start(row, signal),
    { code: 'ENCOUNTER_STATE_CONFLICT' })
  await assert.rejects(createHttpEncounterService(async () => problem(403, 'ACCESS_DENIED'), read).start(row, signal),
    { code: 'ACCESS_DENIED', message: 'You do not have permission to perform this operation.' })
  assert.equal(reads, 2)
})

test('empty history is valid and malformed or cross-patient history is rejected', async () => {
  const serviceFor = payload => {
    const request = async () => Response.json(payload)
    return createHttpEncounterService(request, request)
  }
  assert.deepEqual(await serviceFor([]).previous(patientId, signal), [])
  for (const rows of [[summary(active, { patientId: uuid(20) })], [summary(active, { hasClinicalNote: 'yes' })],
    [summary(active), summary(active)], [summary(active, { encounterId: appointmentId })]]) {
    await assert.rejects(serviceFor(rows).previous(patientId, signal), { code: 'response' })
  }
})

test('reads and writes the note for the recovered encounter and distinguishes missing and locked records', async () => {
  const calls = []
  let saved = false
  let editable = true
  const clinician = createHttpClinicalRecordsService(async (url, options) => {
    calls.push([url, options.method])
    if (url.endsWith('/icd10-codes')) return Response.json([{ code: 'R51', title: 'Headache' }])
    assert.equal(url, notePath)
    if (options.method === 'PUT') {
      if (!editable) return problem(409, 'RECORD_LOCKED')
      assert.deepEqual(JSON.parse(options.body), input)
      saved = true
    }
    return saved ? Response.json({ ...note, editable }) : problem(404, 'CLINICAL_NOTE_NOT_FOUND')
  })
  const codes = await clinician.codes(signal)
  assert.ok(Object.values(validateNote(input, codes.map(code => code.code))).every(value => value === ''))
  assert.ok(validateNote(input, []).icd10Code)
  assert.ok(!validateNote({ ...input, icd10Code: undefined }, []).diagnosis)
  assert.equal(await clinician.note(encounterId, patientId, signal), null)
  assert.equal((await clinician.saveNote(encounterId, patientId, input, signal)).editable, true)
  assert.deepEqual(await clinician.note(encounterId, patientId, signal), note)
  editable = false
  assert.deepEqual(await clinician.note(encounterId, patientId, signal), { ...note, editable: false })
  await assert.rejects(clinician.saveNote(encounterId, patientId, input, signal), { code: 'RECORD_LOCKED' })
  const wrong = createHttpClinicalRecordsService(async () => Response.json({ ...note, patientId: uuid(99) }))
  await assert.rejects(wrong.note(encounterId, patientId, signal), { code: 'response' })
  assert.equal(calls.length, 6)
})

test('Administrator HTTP reads succeed, assigned-physician denials are surfaced and unrelated roles never reach the transport', async t => {
  const { createSprintServiceFactory } = await vite.ssrLoadModule('/src/sprintWorkflows/service.ts')
  const session = createAuthSession()
  const factory = await createSprintServiceFactory(session)
  const signIn = role => session.update({ role, accessToken: 'synthetic-token', tokenType: 'Bearer',
    expiresAt: new Date(Date.now() + 60_000).toISOString() })
  const calls = []
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(init.headers.get('Authorization'), 'Bearer synthetic-token')
    calls.push([init.method ?? 'GET', url])
    if (init.method) return Response.json({ status: 403, code: 'ACCESS_DENIED' }, { status: 403 })
    return url === readPath ? Response.json([summary(completed, { hasClinicalNote: true })]) : Response.json({ ...note, editable: false })
  })
  signIn('Administrator')
  const admin = factory()
  assert.equal(admin.mode, 'http')
  assert.equal(admin.examinations, null)
  // #153: the laboratory workflows now have a real backend.
  for (const property of ['admissions', 'wardInventory', 'shifts', 'laboratory']) assert.ok(admin[property])
  assert.ok(admin.wards)
  assert.ok(admin.hours)
  assert.equal((await admin.encounters.previous(patientId, signal))[0].id, encounterId)
  assert.equal((await admin.clinical.note(encounterId, patientId, signal)).editable, false)
  await assert.rejects(admin.clinical.saveNote(encounterId, patientId, input, signal), { code: 'ACCESS_DENIED' })
  await assert.rejects(admin.encounters.start(row, signal), { code: 'ACCESS_DENIED' })
  assert.equal(canAccessRoute(patientEditPath(patientId), 'Administrator'), true)
  assert.equal(canAccessRoute(patientEditPath(patientId), 'Physician'), false)
  assert.equal(canAccessRoute(physicianSchedulePath, 'Administrator'), true)
  for (const role of ['Receptionist', 'Nurse', 'PatientCareAssistant', 'LabTechnician', 'CleaningStaff']) {
    signIn(role)
    assert.equal(hasPermission(role, 'viewClinicalHistory'), false)
    await assert.rejects(factory().encounters.previous(patientId, signal), { code: '403' })
    await assert.rejects(factory().clinical.note(encounterId, patientId, signal), { code: '403' })
    assert.equal(canAccessRoute(patientViewPath(patientId), role), role === 'Receptionist')
  }
  await assert.rejects(admin.encounters.previous(patientId, signal), { code: '401' })
  assert.deepEqual(calls, [['GET', readPath], ['GET', notePath], ['PUT', notePath], ['POST', '/api/v1/encounters']])
})

test('note form and history render the correct editing permissions and completed-only summaries', async () => {
  const { NoteForm } = await vite.ssrLoadModule('/src/clinicalRecords/ClinicalNoteEditor.tsx')
  const { ExaminationHistoryEntries, HistoricalNote } = await vite.ssrLoadModule('/src/examinations/PreviousExaminations.tsx')
  const form = (status, initial = note, transitioning = false) => renderToStaticMarkup(createElement(NoteForm, {
    row: { ...row, status }, encounterId, initial, transitioning, canSave: () => true, onDirtyChange() {}, onSavingChange() {},
  }))
  assert.match(form('IN_EXAMINATION'), /Save examination note/)
  assert.doesNotMatch(form('IN_EXAMINATION'), /<textarea[^>]*\breadOnly=/i)
  assert.match(form('IN_EXAMINATION', note, true), /<textarea[^>]*disabled/)
  for (const markup of [form('COMPLETED'), form('IN_EXAMINATION', { ...note, editable: false })]) {
    assert.match(markup, /<textarea[^>]*\breadOnly=/i)
    assert.match(markup, /Synthetic complaint/)
    assert.doesNotMatch(markup, /Save examination note/)
  }
  assert.equal(isClinicalNoteEditable('IN_EXAMINATION', true, 'RECORD_LOCKED'), false)
  assert.equal(isClinicalNoteEditable('IN_EXAMINATION', true, 'ACCESS_DENIED'), false)

  const base = { id: encounterId, date: active.startedAt, clinicianName: 'Synthetic physician', diagnosis: 'Synthetic diagnosis', hasClinicalNote: true }
  const clinical = { note: () => assert.fail('History must not fetch a note until a user expands it') }
  const markup = renderToStaticMarkup(createElement(ExaminationHistoryEntries, {
    rows: [{ ...base, status: 'IN_EXAMINATION', clinicianName: 'Active physician' }, { ...base, id: uuid(99), status: 'COMPLETED' }],
    clinical, patientId,
  }))
  assert.match(markup, /Synthetic physician.*Synthetic diagnosis.*Completed.*Note available/)
  assert.doesNotMatch(markup, /Active physician|Synthetic complaint|<input|<textarea/)
  assert.match(renderToStaticMarkup(createElement(ExaminationHistoryEntries, { rows: [], clinical, patientId })), /No previous examinations/)
  assert.match(renderToStaticMarkup(createElement(HistoricalNote, { note })), /Synthetic complaint.*Synthetic findings/)
})

test('completed appointments have no cancel or reschedule control and pending note saves disable completion', async () => {
  const { AppointmentRowActions } = await vite.ssrLoadModule('/src/appointments/AppointmentsPage.tsx')
  const { ExaminationActionButton } = await vite.ssrLoadModule('/src/examinations/PhysicianSchedulePage.tsx')
  const fail = () => assert.fail('A completed appointment must not issue an action')
  const props = { onCancel: fail, onReschedule: fail }
  assert.doesNotMatch(renderToStaticMarkup(createElement(AppointmentRowActions, { ...props, status: 'COMPLETED' })), /<button|Cancel|Reschedule/)
  const scheduled = renderToStaticMarkup(createElement(AppointmentRowActions, { ...props, status: 'SCHEDULED' }))
  assert.match(scheduled, />Cancel<.*>Reschedule</)
  assert.doesNotMatch(scheduled, /Check in/)
  assert.match(renderToStaticMarkup(createElement(AppointmentRowActions, { ...props, status: 'SCHEDULED', onCheckIn: fail })), /Check in/)
  // #361: in HTTP mode too, a checked-in (WAITING) patient can be examined; a No-Show must check in first.
  assert.match(renderToStaticMarkup(createElement(ExaminationActionButton, { status: 'WAITING', demo: false, onClick: fail })), /Start examination/)
  assert.equal(renderToStaticMarkup(createElement(ExaminationActionButton, { status: 'NO_SHOW', demo: false, onClick: fail })), '')
  assert.match(renderToStaticMarkup(createElement(ExaminationActionButton, {
    status: 'IN_EXAMINATION', disabled: true, demo: false, onClick: fail,
  })), /<button[^>]*disabled[^>]*>Complete examination/)
})

test('mock history supports Administrator reads and selection stays explicitly separate from HTTP', async () => {
  let role = 'Administrator'
  const demo = createMockSprintServices(() => role)
  assert.equal(demo.mode, 'demo')
  assert.equal(demo.encounters, null)
  const previous = await demo.examinations.previous('demo-patient-1', signal)
  const withNote = previous.find(entry => entry.hasClinicalNote)
  assert.equal((await demo.clinical.note(withNote.id, 'demo-patient-1', signal)).editable, false)
  await assert.rejects(demo.clinical.saveNote(withNote.id, 'demo-patient-1', input), { code: 'RECORD_LOCKED' })
  role = 'Receptionist'
  await assert.rejects(demo.examinations.previous('demo-patient-1', signal), { code: '403' })
  await assert.rejects(demo.clinical.saveNote(withNote.id, 'demo-patient-1', input), { code: '403' })
  assert.deepEqual([sprintMode(true, true, true), sprintMode(true, false, true), sprintMode(true, true, false), sprintMode(false, true, true)],
    ['demo', 'unavailable', 'http', 'http'])
})

test('PDF validation maps only the verified combination and keeps generic field feedback for other errors', async () => {
  const file = new File(['synthetic invalid PDF'], 'synthetic.pdf', { type: 'application/pdf' })
  const report = { type: 'OTHER', title: 'Synthetic report', reportDate: '2026-12-11' }
  for (const [status, code, field, fieldCode, specific] of [
    [400, 'VALIDATION_FAILED', 'file', 'InvalidPdf', true],
    [400, 'VALIDATION_FAILED', 'file', 'OtherError', false],
    [400, 'VALIDATION_FAILED', 'title', 'InvalidPdf', false],
    [400, 'UNKNOWN', 'file', 'InvalidPdf', false],
    [409, 'VALIDATION_FAILED', 'file', 'InvalidPdf', false],
  ]) {
    const service = createHttpClinicalRecordsService(async (url, options) => {
      assert.equal(url, '/api/v1/patients/' + patientId + '/reports')
      assert.equal(options.method, 'POST')
      assert.equal(options.body.get('file').name, file.name)
      return problem(status, code, [{ field, code: fieldCode, message: 'Sensitive field detail' }])
    })
    await assert.rejects(service.saveReport(patientId, report, file, signal), error => {
      assert.doesNotMatch(error.message, /Sensitive/)
      assert.equal(workflowFieldMessage(error, field), specific
        ? 'The file must be a complete PDF document.' : 'The server rejected this field. Check its value.')
      return true
    })
  }
})
