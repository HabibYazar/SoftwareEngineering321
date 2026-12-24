import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import react from '@vitejs/plugin-react'
import { createServer } from 'vite'
import { appointmentStatuses } from '../src/analytics/model.ts'
import { createHttpAppointmentService } from '../src/appointments/httpAppointmentService.ts'
import { mayCheckIn, mayMarkNoShow, statusLabel } from '../src/appointments/model.ts'
import { tr } from '../src/i18n/tr.ts'
const translate = (_language, text) => tr[text]

// US-16 (#112, #361): arrival (WAITING), No-Show and their separate counts.
const vite = await createServer({
  configFile: false, envFile: false, envPrefix: [], plugins: [react()],
  server: { middlewareMode: true, hmr: false, ws: false, watch: null },
  optimizeDeps: { noDiscovery: true, include: [] },
})
after(() => vite.close())

const id = '6f1c2b9e-3d4a-4f5b-8c6d-7e8f9a0b1c2d'
const patientId = '7a1c2b9e-3d4a-4f5b-8c6d-7e8f9a0b1c2d'
const clinicianId = '8b1c2b9e-3d4a-4f5b-8c6d-7e8f9a0b1c2d'
const startsAt = '2026-12-01T07:00:00Z'
const appointment = status => ({ id, patientId, clinicianId, startsAt, endsAt: '2026-12-01T07:15:00Z', status })

test('No-Show is offered only for a scheduled appointment whose time has passed', () => {
  const before = Date.parse(startsAt) - 60_000
  const after = Date.parse(startsAt) + 60_000
  assert.equal(mayMarkNoShow(appointment('SCHEDULED'), before), false)
  assert.equal(mayMarkNoShow(appointment('SCHEDULED'), after), true)
  for (const status of ['WAITING', 'IN_EXAMINATION', 'COMPLETED', 'CANCELLED', 'NO_SHOW']) {
    assert.equal(mayMarkNoShow(appointment(status), after), false, status)
  }
})

test('arrival is recorded on the day of the appointment, also after a No-Show', () => {
  assert.equal(mayCheckIn(appointment('SCHEDULED'), '2026-12-01'), true)
  assert.equal(mayCheckIn(appointment('NO_SHOW'), '2026-12-01'), true)
  assert.equal(mayCheckIn(appointment('NO_SHOW'), '2026-12-02'), false)
  assert.equal(mayCheckIn(appointment('SCHEDULED'), '2026-11-30'), false)
  for (const status of ['WAITING', 'IN_EXAMINATION', 'COMPLETED', 'CANCELLED']) assert.equal(mayCheckIn(appointment(status), '2026-12-01'), false)
})

test('the client posts to the arrival and No-Show operations and checks the new status', async () => {
  const calls = []
  let reply = 'WAITING'
  const service = createHttpAppointmentService(async (path, init) => {
    calls.push([path, init.method])
    return Response.json(appointment(reply))
  }, {})
  assert.equal((await service.checkIn(id)).status, 'WAITING')
  reply = 'NO_SHOW'
  assert.equal((await service.markNoShow(id)).status, 'NO_SHOW')
  assert.deepEqual(calls, [['/api/v1/appointments/' + id + '/check-in', 'POST'], ['/api/v1/appointments/' + id + '/no-show', 'POST']])
  reply = 'SCHEDULED'
  await assert.rejects(service.markNoShow(id))
  await assert.rejects(service.checkIn(id))

  const conflict = createHttpAppointmentService(async () => Response.json(
    { status: 409, code: 'APPOINTMENT_STATE_CONFLICT', detail: 'The appointment time has not passed yet.' }, { status: 409 }), {})
  await assert.rejects(conflict.markNoShow(id), { code: 'APPOINTMENT_STATE_CONFLICT' })
})

test('schedules accept the new statuses and show them in both languages', async () => {
  const service = createHttpAppointmentService(async () => Response.json([
    { ...appointment('NO_SHOW'), patientName: 'Sentetik Hasta', clinicianName: 'Sentetik Hekim' },
    { ...appointment('WAITING'), id: patientId, patientName: 'Sentetik Hasta', clinicianName: 'Sentetik Hekim' },
  ]), {})
  const rows = await service.schedule({ clinicianId, date: '2026-12-01' }, new AbortController().signal)
  assert.deepEqual(rows.map(row => row.status).sort(), ['NO_SHOW', 'WAITING'])
  assert.equal(statusLabel.NO_SHOW, 'No-show')
  assert.equal(translate('tr', statusLabel.NO_SHOW), 'Gelmedi')
  assert.equal(translate('tr', 'No-Show'), 'Gelmedi')
})

test('the row offers No-Show and, after a No-Show, only the late check-in', async () => {
  const { AppointmentRowActions } = await vite.ssrLoadModule('/src/appointments/AppointmentsPage.tsx')
  const fail = () => assert.fail('no click in a static render')
  const scheduled = renderToStaticMarkup(createElement(AppointmentRowActions, { status: 'SCHEDULED', busy: false, onNoShow: fail, onCheckIn: fail }))
  assert.match(scheduled, />Check in<.*>No-Show</)
  const noShow = renderToStaticMarkup(createElement(AppointmentRowActions, { status: 'NO_SHOW', busy: false, onCancel: fail, onReschedule: fail, onNoShow: fail, onCheckIn: fail }))
  assert.match(noShow, /Check in/)
  assert.doesNotMatch(noShow, /Cancel|Reschedule|No-Show/)
  const noShowWithoutCheckIn = renderToStaticMarkup(createElement(AppointmentRowActions, { status: 'NO_SHOW', busy: false, onCancel: fail }))
  assert.doesNotMatch(noShowWithoutCheckIn, /<button/)
})

test('dashboards count Waiting and No-Show on their own', () => {
  const keys = appointmentStatuses.map(status => status.key)
  assert.ok(keys.includes('waiting') && keys.includes('noShow'))
  assert.equal(new Set(keys).size, keys.length)
  assert.equal(translate('tr', appointmentStatuses.find(status => status.key === 'noShow').label), 'Gelmedi')
})
