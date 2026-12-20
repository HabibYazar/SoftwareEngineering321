import assert from 'node:assert/strict'
import test from 'node:test'
import { createHttpAdminServices } from '../src/admin/httpAdminService.ts'
import { hospitalDate, isFutureAppointmentDay } from '../src/appointments/model.ts'
import { createAuthorizedRequest } from '../src/auth/authorizedRequest.ts'
import { createAuthSession } from '../src/auth/session.ts'
import { hasSavedDiagnosis } from '../src/clinicalRecords/model.ts'
import { adjacentCalendarDate } from '../src/components/dateOnly.ts'
import { createLabOrderHttpClient } from '../src/laboratory/httpLabOrders.ts'
import { httpResponse } from '../src/sprintWorkflows/http.ts'
import { createMockSprintServices } from '../src/sprintWorkflows/mockSprintServices.ts'
import { wardCapacity } from '../src/sprintWorkflows/model.ts'

const signal = new AbortController().signal
const timestamp = '2026-12-15T20:50:00.000Z'
const uuid = number => '00000000-0000-4000-8000-' + String(number).padStart(12, '0')
const sessionData = { role: 'Administrator', tokenType: 'Bearer', accessToken: 'test-token', expiresAt: '2099-01-01T00:00:00Z' }
const apiProblem = (status, code, errors) => Response.json({ status, code, errors, detail: 'private detail' }, { status })

test('audit pages keep system actors without loosening the rest of the DTO', async t => {
  const session = createAuthSession()
  session.update(sessionData)
  const anonymous = { id: 42, occurredAt: timestamp, actor: null, actorRole: null, action: 'SIGN_IN_FAILED',
    category: 'AUTHENTICATION', result: 'FAILURE', entityType: null, entityId: null, source: 'application' }
  let items = [anonymous, { ...anonymous, id: 43, actor: 'qa.admin', actorRole: 'Administrator' }]
  t.mock.method(globalThis, 'fetch', async (path, init) => {
    assert.equal(path, '/api/v1/audit-events?action=SIGN_IN_FAILED&from=2026-12-15&to=2026-12-16&limit=100&offset=100')
    assert.equal(init.headers.get('Authorization'), 'Bearer test-token')
    return Response.json({ items, total: 102, limit: 100, offset: 100 })
  })
  const { apiAudit } = createHttpAdminServices(session)
  const query = { action: 'SIGN_IN_FAILED', from: '2026-12-15', to: '2026-12-16', limit: 100, offset: 100 }
  assert.deepEqual((await apiAudit.search(query, signal)).items, items)
  for (const bad of [{ actor: 421 }, { actorRole: undefined }, { action: null }, { id: '42' }]) {
    items = [{ ...anonymous, ...bad }]
    await assert.rejects(apiAudit.search(query, signal), { code: 'response' })
  }
})

test('known admin errors produce safe messages and duplicate departments use name field feedback', async t => {
  const session = createAuthSession()
  session.update(sessionData)
  const results = [
    [409, 'SELF_DEACTIVATION', undefined, /own account/],
    [409, 'SELF_ROLE_CHANGE', undefined, /own role/],
    [409, 'DOCTOR_ASSIGNMENT_CONFLICT', undefined, /active department/],
    [400, 'VALIDATION_FAILED', [{ field: 'name', code: 'Unique' }], /server rejected/],
    [409, 'CONFLICT', undefined, /availability has changed/],
  ]
  t.mock.method(globalThis, 'fetch', async () => apiProblem(...results[0].slice(0, 3)))
  const { apiStaff } = createHttpAdminServices(session)
  for (let i = 0; i < 5; i++) {
    const [, code, , message] = results[0]
    await assert.rejects(apiStaff.createDepartment('Synthetic department'), error => {
      assert.equal(error.code, code)
      assert.match(error.message, message)
      assert.doesNotMatch(error.message, /private detail/)
      if (i === 3) assert.equal(error.fieldMessages.name, 'A department with this name already exists.')
      return true
    })
    results.shift()
  }
})

test('real and synthetic sessions stay separate even for valid-looking synthetic UUIDs', async () => {
  const session = createAuthSession(null, true)
  session.update(sessionData)
  const request = createAuthorizedRequest(session, 'searchPatients', async () => assert.fail('Synthetic session reached HTTP'))
  assert.equal((await request('/api/v1/patients/' + uuid(1))).status, 403)
  assert.deepEqual(session.getSnapshot().session, sessionData)
})

test('Istanbul calendar navigation crosses month and UTC boundaries, with a future-day-only start restriction', () => {
  const today = hospitalDate(new Date('2026-12-31T21:15:00Z'))
  assert.equal(today, '2027-01-01')
  assert.equal(adjacentCalendarDate(today, -1), '2026-12-31')
  assert.equal(adjacentCalendarDate('2028-02-28', 1), '2028-02-29')
  assert.equal(adjacentCalendarDate('2028-02-30', 1), undefined)
  assert.equal(isFutureAppointmentDay('2027-01-01T23:55:00+03:00', today), false)
  assert.equal(isFutureAppointmentDay('2026-12-31T23:55:00+03:00', today), false)
  assert.equal(isFutureAppointmentDay('2027-01-01T21:00:00Z', today), true)
})

test('demo past schedule exposes unfinished encounters and completion requires a saved diagnosis', async () => {
  const sprint = createMockSprintServices(() => 'Physician', () => new Date(timestamp))
  const rows = await sprint.appointments.schedule({ date: '2026-12-14' }, signal)
  const past = rows.find(row => row.status === 'IN_EXAMINATION')
  assert.ok(past)
  assert.equal(hasSavedDiagnosis(null), false)
  assert.equal(hasSavedDiagnosis({ diagnosis: 'Typed but unsaved' }), false)
  await assert.rejects(sprint.examinations.complete(past.id), { code: 'DIAGNOSIS_REQUIRED' })
  const saved = await sprint.clinical.saveNote(past.encounterId, past.patientId, {
    complaint: 'Synthetic complaint', findings: 'Synthetic findings', diagnosis: 'Synthetic diagnosis',
  }, signal)
  assert.ok(hasSavedDiagnosis(saved))
  assert.equal((await sprint.examinations.complete(past.id)).status, 'COMPLETED')
  const [visit] = await sprint.examinations.previous(past.patientId, signal)
  assert.equal(visit.visitDate, past.startsAt)
  assert.equal(visit.note.editable, false)
})

test('Administrator can book, move and cancel while the demo prevents patient conflicts across physicians', async () => {
  let role = 'Administrator'
  const { appointments, examinations } = createMockSprintServices(() => role, () => new Date('2026-12-15T05:00:00Z'))
  const date = '2026-12-16'
  const [doctor] = await appointments.clinicians('Cardiology', signal)
  const [other] = await appointments.clinicians('Pediatrics', signal)
  const [slot, later] = await appointments.available(doctor.id, date, signal)
  const [sameSlot, laterOther] = await appointments.available(other.id, date, signal)
  const patient = 'demo-patient-2'
  const first = await appointments.book(patient, doctor.id, slot, signal)
  await assert.rejects(appointments.book(patient, other.id, sameSlot, signal), { code: 'PATIENT_ALREADY_BOOKED' })
  const second = await appointments.book(patient, other.id, laterOther, signal)
  await assert.rejects(appointments.move(second.id, sameSlot, signal), { code: 'PATIENT_ALREADY_BOOKED' })
  await assert.rejects(appointments.book('demo-patient-1', doctor.id, slot, signal), { code: 'SLOT_UNAVAILABLE' })
  await assert.rejects(examinations.checkIn(first.id), /Only today/)
  role = 'Physician'
  await assert.rejects(examinations.start(first.id), /scheduled day or later/)
  role = 'Administrator'
  await appointments.cancel(first.id, signal)
  assert.equal((await appointments.move(second.id, sameSlot, signal)).startsAt, sameSlot.startsAt)
  assert.equal((await appointments.book(patient, doctor.id, later, signal)).status, 'SCHEDULED')
})

test('HTTP conflict mapping preserves distinct patient, clinician and generic messages', async () => {
  for (const [code, message] of [['PATIENT_ALREADY_BOOKED', /patient already/], ['SLOT_UNAVAILABLE', /slot is no longer/],
    ['CONFLICT', /availability has changed/]]) {
    await assert.rejects(httpResponse(async () => apiProblem(409, code), '/appointments', { method: 'POST' }),
      { code, message })
  }
})

test('documented lab HTTP calls use precise ID, body and endpoints and reject demo IDs', async () => {
  const calls = []
  const encounterId = uuid(5), orderId = uuid(6)
  const result = { id: uuid(7), resultValue: '12.5', unit: 'g/dL', recordedAt: timestamp }
  const transport = async (path, init) => {
    calls.push([path, init.method ?? 'GET', init.body ? JSON.parse(init.body) : undefined])
    return Response.json(path.endsWith('/results') ? result : { id: orderId, encounterId, testCode: 'HGB', status: 'REQUESTED' })
  }
  const client = createLabOrderHttpClient(transport, transport, transport)
  assert.equal((await client.request(encounterId, 'HGB', signal)).id, orderId)
  assert.deepEqual(await client.record(orderId, { resultValue: '12.5', unit: 'g/dL' }, signal), result)
  assert.deepEqual(await client.result(orderId, signal), result)
  await assert.rejects(client.request('demo-encounter', 'HGB', signal), /server record/)
  await assert.rejects(client.result('demo-laboratory-request', signal), /server record/)
  assert.deepEqual(calls, [
    ['/api/v1/lab-orders', 'POST', { encounterId, testCode: 'HGB' }],
    ['/api/v1/lab-orders/' + orderId + '/results', 'POST', { resultValue: '12.5', unit: 'g/dL' }],
    ['/api/v1/lab-orders/' + orderId + '/results', 'GET', undefined],
  ])
})

test('demo admission transitions govern occupancy, distinguish conflicts, and restrict read-only users', async () => {
  let role = 'Physician'
  const { wards, admissions } = createMockSprintServices(() => role, () => new Date(timestamp))
  assert.deepEqual((await admissions.availableBeds(signal)).map(bed => bed.id), ['n2', 's1'])
  await assert.rejects(admissions.admit('demo-patient-2', 'c1', signal), { code: 'BED_NOT_AVAILABLE' })
  const row = await admissions.admit('demo-patient-2', 'n2', signal)
  assert.equal(wardCapacity((await wards.list(signal))[0]).occupied, 2)
  await assert.rejects(admissions.admit('demo-patient-1', 'n2', signal), { code: 'BED_NOT_AVAILABLE' })
  await assert.rejects(admissions.admit('demo-patient-2', 's1', signal), { code: 'ADMISSION_STATE_CONFLICT' })
  role = 'Receptionist'
  assert.equal((await admissions.list(signal)).length, 2)
  assert.equal(wardCapacity((await wards.list(signal))[0]).occupied, 2)
  await assert.rejects(admissions.availableBeds(signal), { code: '403' })
  await assert.rejects(admissions.discharge(row.id, signal), { code: '403' })
  role = 'Administrator'
  assert.equal((await admissions.discharge(row.id, signal)).dischargedAt, timestamp)
  assert.equal(wardCapacity((await wards.list(signal))[0]).occupied, 1)
  assert.equal((await wards.list(signal))[0].beds.find(bed => bed.id === 'n2').status, 'CLEANING')
  await assert.rejects(admissions.discharge(row.id, signal), { code: 'ADMISSION_STATE_CONFLICT' })
  for (const denied of ['CleaningStaff', 'PatientCareAssistant', 'LabTechnician']) {
    role = denied
    await assert.rejects(admissions.list(signal), { code: '403' })
    await assert.rejects(wards.list(signal), { code: '403' })
  }
})
