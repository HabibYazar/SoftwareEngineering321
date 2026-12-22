import assert from 'node:assert/strict'
import test from 'node:test'
import { createHttpAppointmentService } from '../src/appointments/httpAppointmentService.ts'
import { hospitalDate } from '../src/appointments/model.ts'
import { createAuthorizedRequest } from '../src/auth/authorizedRequest.ts'
import { createAuthSession } from '../src/auth/session.ts'
import { createHttpClinicalRecordsService } from '../src/clinicalRecords/httpClinicalRecordsService.ts'
import { emptyHistory } from '../src/clinicalRecords/model.ts'
import { validateHistory, validateMedication, validateNote, validateReport } from '../src/clinicalRecords/validation.ts'
import { startResourceRequest } from '../src/components/resourceRequest.ts'
import { createMockSprintServices } from '../src/sprintWorkflows/mockSprintServices.ts'
import { sprintMode } from '../src/sprintWorkflows/mode.ts'
import { isOutsideRange, wardCapacity, workingHoursError } from '../src/sprintWorkflows/model.ts'

const day = '2026-12-01'
const clock = () => new Date(day + 'T05:00:00Z')
const sessionSignal = () => new AbortController().signal
const ids = {
  patient: '00000000-0000-4000-8000-000000000001',
  clinician: '00000000-0000-4000-8000-000000000002',
  appointment: '00000000-0000-4000-8000-000000000003',
  encounter: '00000000-0000-4000-8000-000000000004',
  report: '00000000-0000-4000-8000-000000000005',
  medication: '00000000-0000-4000-8000-000000000006',
}
const slot = { startsAt: day + 'T09:15:00+03:00', endsAt: day + 'T09:30:00+03:00' }
const appointment = { ...slot, id: ids.appointment, patientId: ids.patient, clinicianId: ids.clinician, status: 'SCHEDULED' }
const noteInput = { complaint: 'Synthetic complaint', findings: 'Synthetic findings', icd10Code: 'R51' }

function demo() {
  let role = 'Receptionist'
  return { ...createMockSprintServices(() => role, clock), as(next) { role = next } }
}

function problem(status, code, errors) {
  return Response.json({
    status, code, errors, detail: 'Synthetic private detail',
  }, { status, headers: { 'Content-Type': 'application/problem+json' } })
}

function transport(role, permission, handler) {
  const session = createAuthSession()
  session.update({ role, tokenType: 'Bearer', accessToken: 'stub-token', expiresAt: '2099-01-01T00:00:00Z' })
  return createAuthorizedRequest(session, permission, async (url, init) => {
    assert.equal(init.headers.get('Authorization'), 'Bearer stub-token')
    assert.equal(init.cache, 'no-store')
    return handler(url, init)
  })
}

test('appointment HTTP adapter uses existing patient and directory services and exact booking, moving and cancellation contracts', async () => {
  const calls = []
  const request = transport('Receptionist', 'manageAppointments', async (url, init) => {
    calls.push([init.method ?? 'GET', url, init.body ? JSON.parse(init.body) : null])
    if (url.includes('available-slots')) return Response.json([slot])
    if (url.endsWith('/reschedule')) {
      const body = JSON.parse(init.body)
      return Response.json({ ...appointment, ...body })
    }
    if (url.endsWith('/cancel')) return Response.json({ ...appointment, status: 'CANCELLED' })
    if (init.method === 'POST') return Response.json(appointment, { status: 201 })
    return Response.json([{ ...appointment, patientName: 'Synthetic Patient', clinicianName: 'Synthetic Physician' }])
  })
  const query = { mode: 'name', value: 'Synthetic' }
  const service = createHttpAppointmentService(request, {
    accessToken: 'stub-token',
    patientSearch: { async search(givenQuery, token) {
      assert.deepEqual(givenQuery, query)
      assert.equal(token, 'stub-token')
      return [{ id: ids.patient, firstName: 'Synthetic', lastName: 'Patient' }]
    } },
    departments: { async list() { return [{ id: 'department', name: 'Cardiology' }] } },
    staff: { async listClinicians(department) {
      assert.equal(department, 'Cardiology')
      return [{ id: ids.clinician, department, displayName: 'Synthetic Physician' }]
    } },
  })
  assert.deepEqual(await service.patients(query, sessionSignal()), [{ id: ids.patient, name: 'Synthetic Patient' }])
  assert.equal((await service.departments(sessionSignal()))[0].name, 'Cardiology')
  assert.equal((await service.clinicians('Cardiology', sessionSignal()))[0].id, ids.clinician)
  assert.deepEqual(await service.available(ids.clinician, day, sessionSignal()), [slot])
  assert.equal((await service.schedule({ clinicianId: ids.clinician, date: day }, sessionSignal()))[0].id, ids.appointment)
  assert.deepEqual(await service.book(ids.patient, ids.clinician, slot), appointment)
  const moved = { startsAt: day + 'T09:30:00+03:00', endsAt: day + 'T09:45:00+03:00' }
  assert.equal((await service.move(ids.appointment, moved)).startsAt, moved.startsAt)
  assert.equal((await service.cancel(ids.appointment)).status, 'CANCELLED')
  await assert.rejects(service.book('demo-patient-1', ids.clinician, slot), /valid server record/)
  assert.deepEqual(calls, [
    ['GET', '/api/v1/appointments/available-slots?clinicianId=' + ids.clinician + '&date=' + day, null],
    ['GET', '/api/v1/appointments?clinicianId=' + ids.clinician + '&date=' + day, null],
    ['POST', '/api/v1/appointments', { patientId: ids.patient, clinicianId: ids.clinician, ...slot }],
    ['POST', '/api/v1/appointments/' + ids.appointment + '/reschedule', moved],
    ['POST', '/api/v1/appointments/' + ids.appointment + '/cancel', null],
  ])
})

test('physician schedule uses the server-selected physician, orders times and ignores unsupported encounter fields', async () => {
  const request = transport('Physician', 'viewOwnSchedule', async (url, init) => {
    assert.equal(url, '/api/v1/appointments')
    assert.equal(init.method ?? 'GET', 'GET')
    const row = { ...appointment, patientName: 'Synthetic Patient', clinicianName: 'Synthetic Physician', encounterId: ids.encounter }
    return Response.json([{ ...row, id: ids.encounter, startsAt: day + 'T09:30:00+03:00', endsAt: day + 'T09:45:00+03:00' }, row])
  })
  const service = createHttpAppointmentService(request, {})
  const rows = await service.schedule({}, sessionSignal())
  assert.deepEqual(rows.map(row => row.id), [ids.appointment, ids.encounter])
  assert.ok(rows.every(row => !Object.hasOwn(row, 'encounterId')))
  const mixed = createHttpAppointmentService(async () => Response.json([rows[0], { ...rows[1], clinicianId: ids.encounter }]), {})
  await assert.rejects(mixed.schedule({}, sessionSignal()), { code: 'response' })
})

test('appointment HTTP conflicts, authorization, malformed data, cancellation and network errors use safe feedback', async () => {
  const service = createHttpAppointmentService(async () => problem(409, 'SLOT_UNAVAILABLE'), {})
  await assert.rejects(service.book(ids.patient, ids.clinician, slot), { code: 'SLOT_UNAVAILABLE' })
  const unauthorized = createHttpAppointmentService(transport('Nurse', 'manageAppointments', async () => assert.fail('Unauthorized request reached transport')), {})
  await assert.rejects(unauthorized.cancel(ids.appointment), { code: '403' })
  const malformed = createHttpAppointmentService(async () => Response.json([{ ...slot, endsAt: slot.startsAt }]), {})
  await assert.rejects(malformed.available(ids.clinician, day, sessionSignal()), { code: 'response' })
  const aborted = new AbortController()
  aborted.abort()
  const network = createHttpAppointmentService(async () => { throw new TypeError('Synthetic private detail') }, {})
  await assert.rejects(network.available(ids.clinician, day, aborted.signal), { name: 'AbortError' })
  await assert.rejects(network.cancel(ids.appointment), error => error.code === 'network' && !error.message.includes('private'))
})

test('US-05 historical doctor lookup reads deactivated doctors and their schedule without offering a booking path', async () => {
  const calls = []
  const historical = { id: ids.clinician, displayName: 'Synthetic Former Physician' }
  const service = createHttpAppointmentService(async (url, init) => {
    calls.push([init.method ?? 'GET', url])
    if (url.endsWith('/history-clinicians')) return Response.json([historical])
    return Response.json([{ ...appointment, patientName: 'Synthetic Patient', clinicianName: historical.displayName }])
  }, {})
  assert.deepEqual(await service.historicalClinicians(sessionSignal()), [historical])
  const rows = await service.schedule({ clinicianId: ids.clinician, date: day }, sessionSignal())
  assert.equal(rows[0].clinicianName, 'Synthetic Former Physician')
  assert.deepEqual(calls.map(([method, url]) => [method, url.split('?')[0]]), [
    ['GET', '/api/v1/appointments/history-clinicians'], ['GET', '/api/v1/appointments']])
  assert.ok(calls[1][1].includes('clinicianId=' + ids.clinician))

  for (const rows of [[{ id: 'not-a-uuid', displayName: 'Synthetic' }], [{ id: ids.clinician, displayName: ' ' }], [{ id: ids.clinician }], {}]) {
    const malformed = createHttpAppointmentService(async () => Response.json(rows), {})
    await assert.rejects(malformed.historicalClinicians(sessionSignal()), { code: 'response' })
  }
  const forbidden = createHttpAppointmentService(async () => problem(403, 'FORBIDDEN'), {})
  await assert.rejects(forbidden.historicalClinicians(sessionSignal()), error =>
    error.code === 'FORBIDDEN' && !error.message.includes('Synthetic private detail'))
})

test('clinical HTTP adapter uses patient-scoped endpoints, versioned writes and server-confirmed records', async () => {
  const history = { ...emptyHistory(ids.patient), version: 1, chronicConditions: ['Synthetic record'] }
  const medication = { id: ids.medication, name: 'Synthetic medication', startDate: day, status: 'CURRENT', version: 3 }
  const report = { id: ids.report, type: 'HEALTH', title: 'Synthetic report', reportDate: day, authorId: ids.clinician,
    authorName: 'Synthetic Physician', createdAt: day + 'T06:00:00Z' }
  const clinicalNote = { ...noteInput, encounterId: ids.encounter, patientId: ids.patient, diagnosis: 'Synthetic diagnosis',
    editable: true, updatedAt: day + 'T06:00:00Z' }
  const calls = []
  const request = transport('Physician', 'viewOwnSchedule', async (url, init) => {
    const method = init.method ?? 'GET'
    calls.push([method, url])
    if (url.endsWith('/icd10-codes')) return Response.json([{ code: 'R51', title: 'Synthetic diagnosis' }])
    if (url.includes('/clinical-note')) {
      if (method === 'PUT') assert.deepEqual(JSON.parse(init.body), noteInput)
      return Response.json(clinicalNote)
    }
    if (url.endsWith('/medical-history')) {
      if (method === 'PUT') assert.equal(JSON.parse(init.body).version, 0)
      return Response.json(history)
    }
    if (url.includes('/medications')) {
      if (method === 'PUT') assert.equal(JSON.parse(init.body).version, 2)
      if (method === 'POST') assert.equal(Object.hasOwn(JSON.parse(init.body), 'version'), false)
      return Response.json(method === 'GET' ? [medication] : medication)
    }
    if (url.endsWith('/file')) return new Response('Synthetic PDF bytes', { headers: { 'Content-Type': 'application/pdf' } })
    if (method === 'POST') {
      if (init.body instanceof FormData) {
        assert.equal(init.headers.get('Content-Type'), null)
        assert.equal(init.body.get('report').type, 'application/json')
        assert.equal(JSON.parse(await init.body.get('report').text()).title, report.title)
        assert.equal(init.body.get('file').type, 'application/pdf')
        return Response.json({ ...report, attachment: { fileName: 'synthetic.pdf', size: 3, sha256: '0'.repeat(64) } })
      }
      assert.equal(JSON.parse(init.body).content, 'Synthetic text')
      return Response.json(report)
    }
    return Response.json(url.endsWith('/reports') ? [report] : { ...report, content: 'Synthetic detail' })
  })
  const service = createHttpClinicalRecordsService(request)
  const patientBase = '/api/v1/patients/' + ids.patient
  const notePath = '/api/v1/encounters/' + ids.encounter + '/clinical-note'
  const {
    patientId: _patientId, hasAllergies: _hasAllergies, hasDrugAllergies: _hasDrugAllergies,
    lastUpdatedAt: _lastUpdatedAt, ...historyDraft
  } = emptyHistory(ids.patient)
  const signal = sessionSignal()
  assert.equal((await service.codes(signal))[0].code, 'R51')
  assert.deepEqual(await service.note(ids.encounter, ids.patient, signal), clinicalNote)
  assert.deepEqual(await service.saveNote(ids.encounter, ids.patient, noteInput), clinicalNote)
  assert.deepEqual(await service.history(ids.patient, signal), history)
  assert.equal((await service.saveHistory(ids.patient, historyDraft)).version, 1)
  assert.deepEqual(await service.medications(ids.patient, signal), [medication])
  const medicationDraft = { name: medication.name, startDate: day }
  await service.saveMedication(ids.patient, medicationDraft)
  await service.saveMedication(ids.patient, medicationDraft, { ...medication, version: 2 })
  assert.deepEqual(await service.reports(ids.patient, signal), [report])
  const reportDraft = { type: report.type, title: report.title, reportDate: day }
  await service.saveReport(ids.patient, { ...reportDraft, content: 'Synthetic text' })
  await service.saveReport(ids.patient, reportDraft, new File(['PDF'], 'synthetic.pdf', { type: 'application/pdf' }))
  assert.equal((await service.report(ids.patient, ids.report, signal)).content, 'Synthetic detail')
  assert.equal((await service.download(ids.patient, ids.report)).type, 'application/pdf')
  assert.deepEqual(calls, [
    ['GET', '/api/v1/icd10-codes'], ['GET', notePath], ['PUT', notePath],
    ['GET', patientBase + '/medical-history'], ['PUT', patientBase + '/medical-history'],
    ['GET', patientBase + '/medications'], ['POST', patientBase + '/medications'],
    ['PUT', patientBase + '/medications/' + ids.medication], ['GET', patientBase + '/reports'],
    ['POST', patientBase + '/reports'], ['POST', patientBase + '/reports'],
    ['GET', patientBase + '/reports/' + ids.report], ['GET', patientBase + '/reports/' + ids.report + '/file'],
  ])
})

test('clinical adapter rejects cross-patient notes and reports structured field errors without disclosing detail', async () => {
  const unexpected = createHttpClinicalRecordsService(async () => Response.json({ ...emptyHistory(ids.clinician) }))
  await assert.rejects(unexpected.history(ids.patient, sessionSignal()), { code: 'response' })
  const wrongPatientNote = createHttpClinicalRecordsService(async () => Response.json({
    ...noteInput, encounterId: ids.encounter, patientId: ids.clinician, diagnosis: 'Synthetic diagnosis',
    editable: false, updatedAt: day + 'T09:30:00+03:00',
  }))
  await assert.rejects(wrongPatientNote.note(ids.encounter, ids.patient, sessionSignal()), { code: 'response' })
  const missingNote = createHttpClinicalRecordsService(async () => problem(404, 'CLINICAL_NOTE_NOT_FOUND'))
  assert.equal(await missingNote.note(ids.encounter, ids.patient, sessionSignal()), null)
  const missingEncounter = createHttpClinicalRecordsService(async () => problem(404, 'ENCOUNTER_NOT_FOUND'))
  await assert.rejects(missingEncounter.note(ids.encounter, ids.patient, sessionSignal()), { code: 'ENCOUNTER_NOT_FOUND' })
  const validation = createHttpClinicalRecordsService(async () => problem(400, 'VALIDATION_FAILED', [{ field: 'allergies[0].substance' }]))
  await assert.rejects(validation.saveHistory(ids.patient, emptyHistory(ids.patient)), error => {
    assert.deepEqual(error.fields, ['allergies[0].substance'])
    assert.doesNotMatch(error.message, /private/)
    return true
  })
})

test('demo appointment conflicts are atomic, failed rescheduling keeps the original and cancellation frees the slot', async () => {
  const { appointments } = demo()
  const signal = sessionSignal()
  const [patient] = await appointments.patients({ mode: 'name', value: 'Avery' }, signal)
  assert.deepEqual(await appointments.patients({ mode: 'name', value: 'Missing' }, signal), [])
  const [doctor] = await appointments.clinicians('Cardiology', signal)
  const [first, second] = await appointments.available(doctor.id, day, signal)
  const results = await Promise.allSettled([appointments.book(patient.id, doctor.id, first), appointments.book(patient.id, doctor.id, first)])
  assert.deepEqual(results.map(result => result.status), ['fulfilled', 'rejected'])
  const booking = results[0].value
  const originalRows = await appointments.schedule({ clinicianId: doctor.id, date: day }, signal)
  await assert.rejects(appointments.move(booking.id, originalRows[0]), { code: 'SLOT_UNAVAILABLE' })
  const afterFailure = await appointments.schedule({ clinicianId: doctor.id, date: day }, signal)
  assert.equal(afterFailure.find(row => row.id === booking.id).startsAt, first.startsAt)
  assert.equal((await appointments.move(booking.id, second)).startsAt, second.startsAt)
  assert.ok((await appointments.available(doctor.id, day, signal)).some(item => item.startsAt === first.startsAt))
  assert.equal((await appointments.cancel(booking.id)).status, 'CANCELLED')
  assert.ok((await appointments.available(doctor.id, day, signal)).some(item => item.startsAt === second.startsAt))
  await assert.rejects(appointments.cancel(booking.id), { code: 'APPOINTMENT_STATE_CONFLICT' })
  await assert.rejects(appointments.book('unregistered', doctor.id, first), /Patient not found/)
  assert.deepEqual(await appointments.available(doctor.id, '2026-11-30', signal), [])
  const [completed] = await appointments.schedule({ clinicianId: doctor.id, date: '2026-11-30' }, signal)
  await assert.rejects(appointments.cancel(completed.id), { code: 'APPOINTMENT_STATE_CONFLICT' })
})

test('demo booking, same-day check-in, ownership, completion and reverse-ordered history share one state', async () => {
  const sprint = demo()
  const { appointments, examinations, clinical } = sprint
  const signal = sessionSignal()
  const [patient] = await appointments.patients({ mode: 'name', value: 'Avery' }, signal)
  const [doctor] = await appointments.clinicians('Cardiology', signal)
  const [available] = await appointments.available(doctor.id, day, signal)
  const booked = await appointments.book(patient.id, doctor.id, available)
  await examinations.checkIn(booked.id)
  await assert.rejects(examinations.checkIn(booked.id), { code: 'APPOINTMENT_STATE_CONFLICT' })
  await assert.rejects(examinations.previous(patient.id, signal), { code: '403' })
  const [otherDoctor] = await appointments.clinicians('Pediatrics', signal)
  const [another] = await appointments.schedule({ clinicianId: otherDoctor.id, date: day }, signal)
  sprint.as('Physician')
  const ownRows = await appointments.schedule({}, signal)
  assert.equal(ownRows.find(row => row.id === booked.id).status, 'WAITING')
  assert.ok(ownRows.every(row => row.clinicianId === doctor.id))
  await assert.rejects(appointments.schedule({ clinicianId: otherDoctor.id }, signal), { code: '403' })
  await assert.rejects(examinations.start(another.id), /your own/)
  await assert.rejects(examinations.complete(booked.id), { code: 'APPOINTMENT_STATE_CONFLICT' })
  const exam = await examinations.start(booked.id)
  await assert.rejects(examinations.start(booked.id), { code: 'APPOINTMENT_STATE_CONFLICT' })
  await assert.rejects(clinical.saveNote(exam.encounterId, patient.id, {}), { code: 'invalid', fields: ['complaint', 'findings', 'diagnosis'] })
  const note = await clinical.saveNote(exam.encounterId, patient.id, noteInput)
  assert.equal(note.diagnosis, 'Headache')
  assert.equal((await examinations.complete(exam.id)).status, 'COMPLETED')
  assert.equal((await clinical.note(exam.encounterId, patient.id, signal)).editable, false)
  await assert.rejects(clinical.saveNote(exam.encounterId, patient.id, noteInput), { code: 'RECORD_LOCKED' })
  const history = await examinations.previous(patient.id, signal)
  assert.equal(history[0].note.diagnosis, 'Headache')
  assert.ok(history.every((exam, index) => index === 0 || Date.parse(exam.date) < Date.parse(history[index - 1].date)))
  sprint.as('Receptionist')
  await assert.rejects(clinical.note(exam.encounterId, patient.id, signal), { code: '403' })
})

test('medical history distinguishes unknown allergies, enforces versioning and puts drug warnings first', async () => {
  const sprint = demo()
  const signal = sessionSignal()
  sprint.as('Physician')
  const patient = 'demo-patient-2'
  const previous = await sprint.clinical.history(patient, signal)
  assert.equal(previous.lastUpdatedAt, null)
  const draft = { ...previous, allergies: [{ type: 'FOOD', substance: 'Synthetic food' }, { type: 'DRUG', substance: 'Synthetic drug' }] }
  const saved = await sprint.clinical.saveHistory(patient, draft)
  assert.equal(saved.hasAllergies, true)
  assert.equal(saved.hasDrugAllergies, true)
  assert.equal(saved.allergies[0].type, 'DRUG')
  await assert.rejects(sprint.clinical.saveHistory(patient, draft), { code: 'CONCURRENT_UPDATE' })
  assert.match(validateHistory({ ...draft, chronicConditions: ['Duplicate', 'duplicate'] }).chronicConditions, /repeated/)
  assert.match(validateHistory({ ...draft, allergies: [{ type: 'DRUG', substance: ' ' }] })['allergies[0].substance'], /required/)
  sprint.as('Nurse')
  await assert.rejects(sprint.clinical.history(patient, signal), { code: '403' })
})

test('clinical input validation and demo records cover diagnosis, medication dates, chronological reports and synthetic PDF', async () => {
  const sprint = demo()
  sprint.as('Physician')
  const signal = sessionSignal()
  const patient = 'demo-patient-1'
  assert.match(validateNote({ complaint: '', findings: 'X' }, []).diagnosis, /diagnosis/)
  assert.match(validateNote({ complaint: 'X', findings: 'X', icd10Code: 'fake' }, ['R51']).icd10Code, /catalog/)
  assert.match(validateMedication({ name: '', startDate: '2999-01-01' }, day).startDate, /earlier/)
  assert.match(validateMedication({ name: 'X', startDate: day, endDate: '2026-11-30' }, day).endDate, /start date/)
  assert.match(validateMedication({ name: 'X', startDate: day, endDate: '2036-12-02' }, day).endDate, /10 years/)
  const medication = await sprint.clinical.saveMedication(patient, { name: 'Synthetic', startDate: '2026-11-27' })
  assert.equal(medication.status, 'CURRENT')
  await sprint.clinical.saveMedication(patient, { ...medication, endDate: '2026-11-29' }, medication)
  assert.equal((await sprint.clinical.medications(patient, signal))[0].status, 'PAST')
  await assert.rejects(sprint.clinical.saveMedication(patient, medication, medication), { code: 'CONCURRENT_UPDATE' })

  const report = { title: 'Synthetic report', reportDate: day, type: 'HEALTH' }
  const file = sprint.demoPdf()
  assert.match(await file.text(), /^%PDF-1.4/)
  assert.match(validateReport(report, undefined, day).content, /required/)
  const invalidFile = new File(['HTML'], 'synthetic.html', { type: 'text/html' })
  assert.match(validateReport(report, invalidFile, day).file, /PDF/)
  await assert.rejects(sprint.clinical.saveReport(patient, report, new File(['NOT PDF'], file.name, { type: 'application/pdf' })), /built-in synthetic/)
  const attached = await sprint.clinical.saveReport(patient, report, file)
  await sprint.clinical.saveReport(patient, { ...report, reportDate: '2026-11-20', content: 'Synthetic text' })
  const reports = await sprint.clinical.reports(patient, signal)
  assert.deepEqual(reports.map(item => item.reportDate), ['2026-11-20', day])
  assert.equal(reports[0].content, undefined)
  assert.equal((await sprint.clinical.report(patient, reports[0].id, signal)).content, 'Synthetic text')
  assert.equal(await (await sprint.clinical.download(patient, attached.id)).text(), await file.text())
  await assert.rejects(sprint.clinical.download('demo-patient-2', attached.id), /not found/)
})

test('demo laboratory order and result are joined to the same examination and patient and reject invalid or duplicate entries', async () => {
  const sprint = demo()
  const { appointments, examinations, laboratory } = sprint
  const signal = sessionSignal()
  sprint.as('LabTechnician')
  assert.deepEqual(await laboratory.worklist(signal), [])
  sprint.as('Physician')
  const [scheduled] = await appointments.schedule({}, signal)
  const started = await examinations.start(scheduled.id)
  const [catalog] = await laboratory.catalog(signal)
  await assert.rejects(laboratory.request(started.encounterId, started.patientId, 'missing'), /catalog/)
  await laboratory.request(started.encounterId, started.patientId, catalog.code)
  await assert.rejects(laboratory.request(started.encounterId, started.patientId, catalog.code), /already pending/)
  await assert.rejects(laboratory.worklist(signal), { code: '403' })
  sprint.as('LabTechnician')
  const [order] = await laboratory.worklist(signal)
  assert.equal(order.status, 'REQUESTED')
  assert.equal(order.patientName, scheduled.patientName)
  await assert.rejects(laboratory.result(order.id, NaN, ''), /nonnegative/)
  await laboratory.result(order.id, catalog.max + 1, 'Synthetic note')
  await assert.rejects(laboratory.result(order.id, 0, ''), /already has a result/)
  sprint.as('Physician')
  const [result] = await laboratory.byEncounter(started.encounterId, started.patientId, signal)
  assert.equal(result.status, 'COMPLETED')
  assert.equal(result.flag, 'HIGH')
  assert.equal(isOutsideRange(result.test, result.value), true)
  assert.equal(isOutsideRange(result.test, result.test.min), false)
  await assert.rejects(laboratory.byEncounter(started.encounterId, 'demo-patient-2', signal), /not found/)
  for (const [reading, flag] of [[catalog.min - 1, 'LOW'], [catalog.min, 'NORMAL']]) {
    await laboratory.request(started.encounterId, started.patientId, catalog.code)
    sprint.as('LabTechnician')
    const pending = (await laboratory.worklist(signal)).find(row => row.status === 'REQUESTED')
    await laboratory.result(pending.id, reading, '')
    sprint.as('Physician')
    const results = await laboratory.byEncounter(started.encounterId, started.patientId, signal)
    assert.equal(results.find(row => row.id === pending.id).flag, flag)
  }
  await assert.rejects(examinations.complete(started.id), { code: 'DIAGNOSIS_REQUIRED' })
  await sprint.clinical.saveNote(started.encounterId, started.patientId, noteInput, signal)
  await examinations.complete(started.id)
  await assert.rejects(laboratory.request(started.encounterId, started.patientId, catalog.code), /Start the examination/)
})

test('administrator demo hours validate overlaps and affect booking, and ward totals derive from reported beds', async () => {
  const sprint = demo()
  const signal = sessionSignal()
  sprint.as('CleaningStaff')
  await assert.rejects(sprint.wards.list(signal), { code: '403' })
  sprint.as('Administrator')
  const [doctor] = await sprint.hours.doctors(signal)
  const first = { day: 'Tuesday', start: '12:00', end: '13:00' }
  const overlap = { ...first, start: '12:30' }
  assert.match(workingHoursError([first, overlap]), /overlap/)
  assert.match(workingHoursError([{ ...first, end: '12:07' }]), /quarter-hour/)
  await assert.rejects(sprint.hours.save(doctor.id, [first, overlap]), /overlap/)
  await sprint.hours.save(doctor.id, [first])
  assert.deepEqual(await sprint.hours.list(doctor.id, signal), [first])
  const [ward] = await sprint.wards.list(signal)
  assert.deepEqual(wardCapacity(ward), { total: 2, occupied: 1, available: 1 })
  assert.deepEqual(wardCapacity({ beds: [] }), { total: 0, occupied: 0, available: 0 })
  sprint.as('Receptionist')
  const available = await sprint.appointments.available(doctor.id, day, signal)
  assert.equal(available.length, 4)
  assert.match(available[0].startsAt, /T12:00/)
  assert.equal(hospitalDate(new Date('2026-11-30T22:15:00Z')), day)
})

test('demo flags require development plus explicit synthetic auth and pending loads suppress stale errors or records', async () => {
  assert.equal(sprintMode(false, true, true), 'http')
  assert.equal(sprintMode(true, true, false), 'http')
  assert.equal(sprintMode(true, false, true), 'unavailable')
  assert.equal(sprintMode(true, true, true), 'demo')
  const states = []
  let resolve
  const abort = startResourceRequest(() => new Promise(done => { resolve = done }), result => states.push(result))
  assert.deepEqual(states, [])
  abort()
  resolve(['stale synthetic record'])
  await Promise.resolve()
  assert.deepEqual(states, [])
  startResourceRequest(async () => { throw new Error('Synthetic failure') }, result => states.push(result))
  await Promise.resolve()
  assert.equal(states[0].status, 'error')
  startResourceRequest(async () => [], result => states.push(result))
  await Promise.resolve()
  assert.deepEqual(states[1], { status: 'success', data: [] })
})
