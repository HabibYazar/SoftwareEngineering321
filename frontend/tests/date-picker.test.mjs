import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import test from 'node:test'
import { dateMatchModifiers } from 'react-day-picker'
import { createHttpAppointmentService } from '../src/appointments/httpAppointmentService.ts'
import { hospitalDate } from '../src/appointments/model.ts'
import { createHttpClinicalRecordsService } from '../src/clinicalRecords/httpClinicalRecordsService.ts'
import { earliestClinicalDate, medicationEndLimit, validateMedication, validateReport } from '../src/clinicalRecords/validation.ts'
import { calendarDateValue, calendarDay, calendarView, isDateOnly, localDateValue, selectedDateValue } from '../src/components/dateOnly.ts'
import { draftFromPatient, validateProfile } from '../src/patients/profile/model.ts'
import { earliestPatientBirthDate, emptyRegistration, validateRegistration } from '../src/patients/validation.ts'
import { syntheticTurkishNationalId } from './fixtures/turkishNationalId.mjs'

const draft = {
  ...emptyRegistration, firstName: 'Synthetic', lastName: 'Calendar', nationalId: syntheticTurkishNationalId('100000078'),
  dateOfBirth: '2000-02-29', gender: 'Female', phone: '05000000000', address: 'Synthetic address', conditionLevel: 'MILD',
}
const patientId = '00000000-0000-4000-8000-000000000078'
const clinicianId = '00000000-0000-4000-8000-000000000079'
const today = '2026-12-01'

test('calendar selections serialize as date-only strings and match inclusive DayPicker limits', () => {
  const min = '1900-01-01'
  const max = '2026-12-01'
  const bounds = { min, max }
  const view = calendarView('', today, bounds)
  assert.equal(calendarDateValue(view.startMonth), min)
  assert.equal(calendarDateValue(view.endMonth), max)
  for (const value of ['1899-12-31', min, '2000-02-29', max, '2026-12-02']) {
    const allowed = value >= min && value <= max
    const day = calendarDay(value)
    assert.equal(dateMatchModifiers(day, [{ before: view.disabled.before }, { after: view.disabled.after }]), !allowed)
    assert.equal(selectedDateValue(day, bounds), allowed ? value : undefined)
  }
  assert.equal(selectedDateValue(undefined, bounds), undefined)
  assert.equal(calendarDateValue(calendarView('1899-12-31', today, bounds).month), min)
  assert.equal(calendarDateValue(calendarView('2026-12-02', today, bounds).month), max)
})

test('invalid calendar dates are rejected without rolling to the next month', () => {
  for (const invalid of ['', '0000-01-01', '2026-02-29', '1900-02-29', '2026-02-30', '2026-00-01',
    '2026-01-00', '2026-13-01', '2026-01-1', '10000-01-01', '2026-12-01T00:00:00Z']) {
    assert.equal(isDateOnly(invalid), false)
    assert.equal(calendarDay(invalid), undefined)
  }
  for (const valid of ['0001-01-01', '0099-02-14', '2000-02-29', '9999-12-31']) {
    assert.equal(calendarDateValue(calendarDay(valid)), valid)
  }
})

test('birth date calendar and both patient forms keep the existing earliest and future date rules', () => {
  const tomorrow = '9999-12-31'
  const { payload } = validateRegistration(draft, false)
  const existing = { ...payload, id: patientId }
  for (const [dateOfBirth, accepted] of [['1899-12-31', false], [earliestPatientBirthDate, true], ['2000-02-29', true],
    ['1900-02-29', false], [localDateValue(), true], [tomorrow, false]]) {
    const selection = selectedDateValue(calendarDay(dateOfBirth), { min: earliestPatientBirthDate, max: localDateValue() })
    assert.equal(selection, accepted ? dateOfBirth : undefined)
    assert.equal(validateRegistration({ ...draft, dateOfBirth }, false).payload?.dateOfBirth, selection)
    assert.equal(validateProfile({ ...draftFromPatient(existing), dateOfBirth }, false, existing).payload?.dateOfBirth, selection)
  }
})

test('calendar selection for appointment browsing and rescheduling preserves date parameters and slot offsets', async () => {
  const seen = []
  const service = createHttpAppointmentService(async (path, init) => {
    seen.push({ path, body: init.body })
    return Response.json([])
  }, {})
  const previousDate = selectedDateValue(calendarDay('2026-11-30'), {})
  const rescheduleDate = selectedDateValue(calendarDay(today), { min: today })
  assert.equal(selectedDateValue(calendarDay(previousDate), { min: today }), undefined)
  const signal = new AbortController().signal
  await service.schedule({ clinicianId, date: previousDate }, signal)
  await service.available(clinicianId, rescheduleDate, signal)
  assert.deepEqual(seen, [
    { path: '/api/v1/appointments?clinicianId=' + clinicianId + '&date=2026-11-30', body: undefined },
    { path: '/api/v1/appointments/available-slots?clinicianId=' + clinicianId + '&date=2026-12-01', body: undefined },
  ])
})

test('clinical constraints retain start, end and report boundaries and allow optional end date clearing', () => {
  const endLimit = medicationEndLimit(today)
  const startBounds = { min: earliestClinicalDate, max: today }
  const endBounds = { min: today, max: endLimit }
  assert.equal(endLimit, '2036-12-01')
  assert.equal(medicationEndLimit('2024-02-29'), '2034-02-28')
  assert.equal(selectedDateValue(calendarDay(earliestClinicalDate), startBounds), earliestClinicalDate)
  assert.equal(selectedDateValue(calendarDay('2026-12-02'), startBounds), undefined)
  assert.equal(selectedDateValue(calendarDay('2026-11-30'), endBounds), undefined)
  assert.equal(selectedDateValue(calendarDay(endLimit), endBounds), endLimit)
  assert.equal(selectedDateValue(calendarDay('2036-12-02'), endBounds), undefined)
  assert.equal(validateMedication({ name: 'Synthetic medication', startDate: today, endDate: '' }, today).endDate, '')
  assert.match(validateMedication({ name: 'Synthetic medication', startDate: today, endDate: '2027-02-29' }, today).endDate, /valid date/)
  assert.match(validateMedication({ name: 'Synthetic medication', startDate: '2026-12-02' }, today).startDate, /earlier date/)
  assert.match(validateReport({ type: 'HEALTH', title: 'Synthetic report', content: 'Synthetic details', reportDate: '2026-02-30' }, undefined, today).reportDate, /valid date/)
})

test('clinical adapters preserve date-only request bodies and omit a cleared optional medication end date', async () => {
  const calls = []
  const service = createHttpClinicalRecordsService(async (path, init) => {
    const body = JSON.parse(init.body)
    calls.push({ path, body })
    return path.endsWith('/medications')
      ? Response.json({ ...body, id: clinicianId, status: 'CURRENT', version: 0 })
      : Response.json({ ...body, id: clinicianId, authorId: clinicianId, authorName: 'Synthetic physician', createdAt: '2026-12-01T12:00:00Z' })
  })
  const date = selectedDateValue(calendarDay(today), { max: today })
  await service.saveMedication(patientId, { name: 'Synthetic medication', startDate: date, endDate: undefined })
  await service.saveReport(patientId, { type: 'HEALTH', title: 'Synthetic report', reportDate: date, content: 'Synthetic details' })
  assert.equal(calls[0].body.startDate, today)
  assert.equal(Object.hasOwn(calls[0].body, 'endDate'), false)
  assert.equal(calls[1].body.reportDate, today)
})

test('date-only calendar serialization is stable across extreme and DST time zones', () => {
  const moduleUrl = new URL('../src/components/dateOnly.ts', import.meta.url).href
  const script = `
    import { calendarDay, selectedDateValue } from ${JSON.stringify(moduleUrl)}
    process.stdout.write(['2011-12-30', '2024-03-10', '2024-11-03'].map(day => selectedDateValue(calendarDay(day), {})).join(','))
  `
  for (const TZ of ['Etc/UTC', 'Pacific/Apia', 'Pacific/Kiritimati', 'America/Los_Angeles', 'Europe/Istanbul']) {
    const result = execFileSync(process.execPath, ['--input-type=module', '-e', script], { env: { ...process.env, TZ }, encoding: 'utf8' })
    assert.equal(result, '2011-12-30,2024-03-10,2024-11-03', TZ)
  }
  const instant = new Date('2026-11-30T22:15:00Z')
  assert.equal(calendarDateValue(instant), '2026-11-30')
  assert.equal(hospitalDate(instant), '2026-12-01')
})
