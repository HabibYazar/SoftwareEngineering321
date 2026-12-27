import assert from 'node:assert/strict'
import test, { after } from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'
import { readActivity } from '../src/admin/audit/activityReader.ts'
import { auditHours } from '../src/admin/audit/auditBuckets.ts'
import { changeSummary, dayText, editDraft, isChanged, rebaseDraft, startDraft, undoDraft } from '../src/admin/hours/hoursDraft.ts'
import { createHttpWorkingHoursService } from '../src/admin/hours/httpWorkingHoursService.ts'
import { createHttpAdminServices } from '../src/admin/httpAdminService.ts'
import { createHttpAppointmentService } from '../src/appointments/httpAppointmentService.ts'
import { createAuthSession } from '../src/auth/session.ts'
import { tr } from '../src/i18n/tr.ts'
import { httpJson } from '../src/sprintWorkflows/http.ts'

const vite = await createServer({ server: { middlewareMode: true, watch: null }, appType: 'custom' })
after(() => vite.close())
const signal = () => new AbortController().signal
const problem = (status, code) => Response.json({ status, code, detail: 'Synthetic private text' }, { status })
function auditService(t, respond) {
  const session = createAuthSession()
  session.update({ role: 'Administrator', tokenType: 'Bearer', accessToken: 'synthetic-test-token',
    expiresAt: new Date(Date.now() + 60_000).toISOString(), username: 'admin.test' })
  t.mock.method(globalThis, 'fetch', respond)
  return createHttpAdminServices(session).apiAudit
}
const doctor = '11111111-1111-4111-8111-111111111111'
const range = (day, start, end) => ({ day, start, end })

test('#112 a waiting appointment offers Cancel but neither Reschedule, Check in nor No-Show', async () => {
  const { AppointmentRowActions } = await vite.ssrLoadModule('/src/appointments/AppointmentsPage.tsx')
  const act = () => assert.fail('no click in a static render')
  const row = (status, props) => renderToStaticMarkup(createElement(AppointmentRowActions, { status, busy: false, ...props }))
  const all = { onCancel: act, onReschedule: act, onCheckIn: act, onNoShow: act }
  assert.match(row('WAITING', all), />Cancel</)
  assert.doesNotMatch(row('WAITING', all), /Reschedule|Check in|No-Show/)
  assert.doesNotMatch(row('WAITING', { onReschedule: act, onCheckIn: act }), /<button/, 'no permission, no action')
  for (const status of ['IN_EXAMINATION', 'COMPLETED', 'CANCELLED']) assert.doesNotMatch(row(status, all), /<button/)
})

test('#163 the bookable flag of history clinicians is read, optional and strictly boolean', async () => {
  const read = rows => createHttpAppointmentService(async () => Response.json(rows), {}).historicalClinicians(signal())
  const row = { id: doctor, displayName: 'Synthetic Former Physician' }
  assert.deepEqual(await read([{ ...row, bookable: false }]), [{ ...row, bookable: false }])
  assert.deepEqual(await read([row]), [row])
  await assert.rejects(read([{ ...row, bookable: 'no' }]), { code: 'response' })
})

test('#313 every blocked change of an occupied bed or ward names its own reason in both languages', async () => {
  const text = (path, method, status = 409, code = 'BED_STATUS_CONFLICT') =>
    httpJson(async () => problem(status, code), path, { method }).then(() => assert.fail('must be rejected'), error => error.message)
  const ward = await text('/wards/' + doctor, 'PUT'), move = await text('/beds/' + doctor, 'PUT')
  const remove = await text('/beds/' + doctor, 'DELETE'), state = await text('/beds/' + doctor + '/status', 'PUT')
  assert.match(ward, /ward cannot be closed because it has admitted patients/)
  assert.match(move, /cannot be moved to another ward because a patient is admitted/)
  assert.match(remove, /cannot be removed because a patient is admitted/)
  assert.match(state, /status of this bed cannot be changed because a patient is admitted/)
  for (const message of [ward, move, remove, state]) assert.ok(tr[message] && tr[message] !== message, message)
  const other = await text('/admissions', 'POST')
  assert.ok(![ward, move, remove, state].includes(other), 'admission keeps its own message')
  assert.notEqual(await text('/beds/' + doctor + '/status', 'PUT', 403, 'FORBIDDEN'), state, 'a refused permission is not an occupied bed')
})

test('#152 the activity chart is one request and shows the same totals', async t => {
  const now = Date.parse('2026-12-21T13:37:00Z'), calls = []
  const service = auditService(t, async (url, init) => {
    calls.push([init?.method ?? 'GET', url])
    return Response.json({ from: '2026-12-20T13:37:00Z', to: '2026-12-21T13:37:00Z', counts: [
      { hour: '2026-12-20T21:00:00Z', result: 'DENIED', count: 3 }, { hour: '2026-12-21T13:00:00Z', result: 'SUCCESS', count: 12000 }] })
  })
  const { events, since } = await readActivity(service, signal(), now)
  assert.deepEqual(calls, [['GET', '/api/v1/audit-events/activity']])
  const hours = auditHours(events, now, since)
  assert.equal(hours.reduce((sum, hour) => sum + hour.counts.SUCCESS, 0), 12000)
  assert.equal(hours.find(hour => hour.label === '00:00').counts.DENIED, 3)
  for (const bad of [{}, { from: 'x', to: 'y', counts: [] }, { from: '2026-12-20T13:37:00Z', to: '2026-12-21T13:37:00Z', counts: [{ hour: '2026-12-20T21:00:00Z', result: 'DENIED', count: -1 }] }])
    await assert.rejects(auditService(t, async () => Response.json(bad)).activity(signal()))
})

test('#192 a save sends the hours it was based on and explains a conflict', async () => {
  const loaded = [range('Monday', '09:00', '12:00')], next = [range('Tuesday', '10:00', '14:00')]
  let sent
  const service = respond => createHttpWorkingHoursService(fetch, async (_url, init) => { sent = JSON.parse(init.body); return respond() })
  await service(() => Response.json({ ranges: sent.ranges })).save(doctor, next, signal(), loaded)
  assert.deepEqual(sent, { ranges: [{ dayOfWeek: 2, start: '10:00', end: '14:00' }], expectedRanges: [{ dayOfWeek: 1, start: '09:00', end: '12:00' }] })
  await assert.rejects(service(() => problem(409, 'CONCURRENT_UPDATE')).save(doctor, next, signal(), loaded), error => {
    assert.equal(error.code, 'CONCURRENT_UPDATE')
    assert.match(error.message, /Nothing was saved, and your changes are still here/)
    assert.ok(tr[error.message])
    return true
  })
})

test('#192 after a conflict only the days changed here are kept, in one undo step', () => {
  const saved = [range('Monday', '09:00', '12:00'), range('Wednesday', '09:00', '17:00')]
  const draft = editDraft(startDraft(saved), [range('Monday', '08:00', '12:00'), saved[1]], 'manual')
  const latest = [range('Monday', '10:00', '12:00'), range('Wednesday', '13:00', '17:00'), range('Friday', '09:00', '10:00')]
  const merged = rebaseDraft(draft, latest)
  assert.deepEqual(['Monday', 'Wednesday', 'Friday'].map(day => dayText(merged.ranges, day)), ['08:00–12:00', '13:00–17:00', '09:00–10:00'])
  assert.deepEqual(changeSummary(merged).map(change => change.day), ['Monday'], 'only the own change is still unsaved')
  assert.deepEqual(undoDraft(merged).ranges, latest)
  assert.equal(isChanged(rebaseDraft(startDraft(saved), latest)), false)
})
