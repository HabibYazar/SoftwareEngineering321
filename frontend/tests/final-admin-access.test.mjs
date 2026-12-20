import assert from 'node:assert/strict'
import { test } from 'node:test'
import { validateShift, shiftDuration } from '../src/admin/shifts/model.ts'
import { createHttpAppointmentService } from '../src/appointments/httpAppointmentService.ts'
import { createMockSprintServices } from '../src/sprintWorkflows/mockSprintServices.ts'
import { validLabResultValue, wardCapacity } from '../src/sprintWorkflows/model.ts'

const signal = new AbortController().signal
const day = '2026-12-22'
const now = () => new Date(day + 'T08:00:00+03:00')
const note = { complaint: 'Synthetic symptom', findings: 'Synthetic examination', diagnosis: 'Synthetic diagnosis' }

test('Administrator can run the explicit demo examination, check-in, note and laboratory workflows for a selected doctor', async () => {
  const { appointments, examinations, clinical, laboratory } = createMockSprintServices(() => 'Administrator', now)
  const [doctor] = await appointments.clinicians('Pediatrics', signal)
  const [scheduled] = await appointments.schedule({ clinicianId: doctor.id, date: day }, signal)
  await examinations.checkIn(scheduled.id)
  const [waiting] = await appointments.schedule({ clinicianId: doctor.id, date: day }, signal)
  assert.equal(waiting.status, 'WAITING')
  const active = await examinations.start(waiting.id)
  await assert.rejects(examinations.complete(active.id), { code: 'DIAGNOSIS_REQUIRED' })
  await clinical.saveNote(active.encounterId, active.patientId, note, signal)
  const [labTest] = await laboratory.catalog(signal)
  await laboratory.request(active.encounterId, active.patientId, labTest.code)
  const [pending] = await laboratory.worklist(signal)
  assert.equal(pending.status, 'REQUESTED')
  const result = labTest.max + 1
  await laboratory.result(pending.id, result, '', signal)
  const [completed] = await laboratory.byEncounter(active.encounterId, active.patientId, signal)
  assert.equal(completed.flag, 'HIGH')
  assert.equal(completed.value, result)
  assert.equal((await examinations.complete(active.id)).status, 'COMPLETED')
  assert.equal((await clinical.note(active.encounterId, active.patientId, signal)).editable, false)
})

test('the Doctor and Physician demo roles use their own schedules and still reject cross-doctor actions', async () => {
  let role = 'Physician'
  const { appointments, examinations } = createMockSprintServices(() => role, now)
  const [first] = await appointments.schedule({ date: day }, signal)
  role = 'Doctor'
  const [second] = await appointments.schedule({ date: day }, signal)
  assert.notEqual(first.clinicianId, second.clinicianId)
  await assert.rejects(appointments.schedule({ clinicianId: first.clinicianId, date: day }, signal), { code: '403' })
  await assert.rejects(examinations.start(first.id), /own appointment/)
  assert.equal((await examinations.start(second.id)).status, 'IN_EXAMINATION')
})

test('US-24 demo shares bed state across admission, discharge, occupancy and the cleaning queue', async () => {
  let role = 'Administrator'
  const { wards, admissions, wardInventory: inventory } = createMockSprintServices(() => role, now)
  await assert.rejects(inventory.setWardActive('demo-ward-1', false, signal), { code: 'BED_STATUS_CONFLICT' })
  await assert.rejects(inventory.removeBed('n1', signal), { code: 'BED_STATUS_CONFLICT' })
  await assert.rejects(inventory.saveBed({ id: 'n1', wardId: 'demo-ward-2', label: 'Other' }, signal), { code: 'BED_STATUS_CONFLICT' })
  await inventory.saveWard({ name: 'Synthetic unit' }, signal)
  const newWard = (await inventory.list(signal)).find(ward => ward.name === 'Synthetic unit')
  await inventory.saveBed({ wardId: newWard.id, label: 'A1' }, signal)
  const [{ id: addedBed }] = (await inventory.list(signal)).find(ward => ward.id === newWard.id).beds
  await inventory.saveBed({ id: addedBed, wardId: 'demo-ward-2', label: 'S-02' }, signal)
  await inventory.setWardActive(newWard.id, false, signal)
  await inventory.setWardActive(newWard.id, true, signal)
  await inventory.removeBed(addedBed, signal)
  role = 'Nurse'
  await assert.rejects(inventory.saveWard({ name: 'Restricted' }, signal), { code: '403' })
  await assert.rejects(inventory.setStatus('s1', 'OUT_OF_SERVICE', '', signal), /reason/)
  await inventory.setStatus('s1', 'OUT_OF_SERVICE', 'Synthetic maintenance', signal)
  assert.equal((await wards.list(signal))[1].beds[0].reason, 'Synthetic maintenance')
  assert.equal((await admissions.availableBeds(signal)).some(bed => bed.id === 's1'), false)
  const admitted = await admissions.admit('demo-patient-2', 'n2', signal)
  await admissions.discharge(admitted.id, signal)
  assert.deepEqual(wardCapacity((await wards.list(signal))[0]), { occupied: 1, available: 0, total: 2 })
  role = 'CleaningStaff'
  assert.deepEqual((await inventory.cleaning(signal)).map(bed => bed.id), ['n2'])
  await assert.rejects(inventory.list(signal), { code: '403' })
  await assert.rejects(inventory.setStatus('n2', 'AVAILABLE', '', signal), { code: '403' })
  await assert.rejects(inventory.finishCleaning('s1', signal), { code: 'BED_STATUS_CONFLICT' })
  await inventory.finishCleaning('n2', signal)
  assert.equal((await inventory.cleaning(signal)).length, 0)
  role = 'Physician'
  assert.equal((await admissions.availableBeds(signal)).some(bed => bed.id === 'n2'), true)
})

test('US-25 demo validates 48-hour shifts, allows back-to-back entries and adds bookable time outside weekly hours', async () => {
  let role = 'Administrator'
  const { appointments, shifts } = createMockSprintServices(() => role, now)
  const [doctor] = await shifts.doctors(signal)
  const input = { clinicianId: doctor.id, type: 'ON_CALL', start: day + 'T22:00', end: '', endMode: 'duration', duration: '48' }
  const planned = validateShift(input, [])
  assert.equal(shiftDuration(planned.input.startsAt, planned.input.endsAt), 48)
  await shifts.save(planned.input, signal)
  const [saved] = await shifts.list(signal)
  const following = { ...input, start: '2026-12-24T22:00', duration: '2' }
  assert.ok(validateShift(following, [saved]).input)
  assert.match(validateShift({ ...following, start: '2026-12-24T21:45' }, [saved]).error, /overlap/)
  assert.match(validateShift({ ...input, endMode: 'date', end: day + 'T21:00' }, []).error, /after the start/)
  assert.equal((await appointments.available(doctor.id, '2026-12-23', signal))
    .some(slot => slot.startsAt === '2026-12-23T02:00:00+03:00'), true)
  role = 'Receptionist'
  await assert.rejects(shifts.remove(saved.id, signal), { code: '403' })
  role = 'Administrator'
  await shifts.remove(saved.id, signal)
  assert.equal((await appointments.available(doctor.id, '2026-12-23', signal))
    .some(slot => slot.startsAt === '2026-12-23T02:00:00+03:00'), false)
})

test('booking and rescheduling distinguish an explicit patient conflict, doctor-slot conflict and generic 409', async () => {
  const id = '00000000-0000-4000-8000-000000000001'
  const slot = { startsAt: day + 'T09:00:00+03:00', endsAt: day + 'T09:15:00+03:00' }
  for (const [code, message] of [
    ['PATIENT_ALREADY_BOOKED', 'The patient already has an appointment at this time.'],
    ['SLOT_UNAVAILABLE', 'That slot is no longer available. Choose another time.'],
    ['CONFLICT', 'The record or its availability has changed. Reload and try again.'],
  ]) {
    const paths = []
    const request = async (path, init) => {
      paths.push(path)
      assert.equal(init.method, 'POST')
      return Response.json({ status: 409, code }, { status: 409, headers: { 'Content-Type': 'application/problem+json' } })
    }
    const service = createHttpAppointmentService(request, {})
    await assert.rejects(service.book(id, id, slot, signal), { code, message })
    await assert.rejects(service.move(id, slot, signal), { code, message })
    assert.deepEqual(paths, ['/api/v1/appointments', '/api/v1/appointments/' + id + '/reschedule'])
  }
})

test('laboratory value validation preserves the V16 numeric precision and range bounds', () => {
  for (const value of [0, 1, 1.2345, 0.0001]) assert.equal(validLabResultValue(value), true)
  for (const value of [-0.01, 1.23456, 0.00001, Infinity, NaN]) assert.equal(validLabResultValue(value), false)
})
