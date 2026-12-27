import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createHttpWardInventory } from '../src/wards/httpWardService.ts'
import { tr } from '../src/i18n/tr.ts'

// US-24 (#361): maintenance plan of an out-of-service bed, worklist and staff list.
const bedId = '6f1c2b9e-3d4a-4f5b-8c6d-7e8f9a0b1c2d'
const wardId = '7a1c2b9e-3d4a-4f5b-8c6d-7e8f9a0b1c2d'
const staffId = '8b1c2b9e-3d4a-4f5b-8c6d-7e8f9a0b1c2d'
const signal = new AbortController().signal
const bed = (status, extra = {}) => ({ id: bedId, wardId, label: 'B-1', occupied: false, status, version: 2,
  statusChangedAt: '2026-12-24T08:00:00Z', ...(status === 'OUT_OF_SERVICE' ? { statusReason: 'Arıza' } : {}), ...extra })

function inventory(handler) {
  const calls = []
  const request = async (path, init = {}) => {
    calls.push({ path, method: init.method ?? 'GET', body: init.body ? JSON.parse(init.body) : undefined })
    return handler(path, init)
  }
  return { calls, service: createHttpWardInventory({ read: request, manage: request, status: request, cleaning: request, includeClosed: () => false }) }
}

test('the plan travels only with Out of Service and finishing sends no plan', async () => {
  const { calls, service } = inventory((_, init) => Response.json(bed(JSON.parse(init.body).status)))
  await service.setStatus(bedId, 'OUT_OF_SERVICE', 'Arıza', signal, { responsibleId: staffId, dueOn: '2026-12-30' })
  await service.setStatus(bedId, 'OUT_OF_SERVICE', 'Arıza', signal, {})
  await service.setStatus(bedId, 'AVAILABLE', '', signal)
  await service.setStatus(bedId, 'CLEANING', '', signal, { responsibleId: staffId, dueOn: '2026-12-30' })
  assert.deepEqual(calls.map(call => call.body), [
    { status: 'OUT_OF_SERVICE', statusReason: 'Arıza', maintenanceResponsibleId: staffId, maintenanceDueOn: '2026-12-30' },
    { status: 'OUT_OF_SERVICE', statusReason: 'Arıza', maintenanceResponsibleId: null, maintenanceDueOn: null },
    { status: 'AVAILABLE', statusReason: null },
    { status: 'CLEANING', statusReason: null },
  ])
  assert.ok(calls.every(call => call.path === '/api/v1/beds/' + bedId + '/status' && call.method === 'PUT'))
})

test('the worklist keeps overdue beds, their plan and beds without one', async () => {
  const { calls, service } = inventory(() => Response.json([
    { bedId, label: 'B-1', wardId, wardName: 'Sentetik Servis', statusReason: 'Arıza', since: '2026-12-20T08:00:00Z',
      responsibleId: staffId, responsibleName: 'Sentetik Hemşire', responsibleRole: 'Nurse', dueOn: '2026-12-22', overdue: true },
    { bedId: staffId, label: 'B-2', wardId, wardName: 'Sentetik Servis', statusReason: 'Boya', since: '2026-12-23T08:00:00Z',
      responsibleId: null, responsibleName: null, responsibleRole: null, dueOn: null, overdue: false },
  ]))
  const beds = await service.maintenance(signal)
  assert.equal(calls[0].path, '/api/v1/beds/maintenance')
  assert.deepEqual(beds[0], { id: bedId, label: 'B-1', wardName: 'Sentetik Servis', overdue: true, since: '2026-12-20T08:00:00Z',
    reason: 'Arıza', responsibleId: staffId, responsibleName: 'Sentetik Hemşire', responsibleRole: 'Nurse', dueOn: '2026-12-22' })
  assert.deepEqual(beds[1], { id: staffId, label: 'B-2', wardName: 'Sentetik Servis', overdue: false, since: '2026-12-23T08:00:00Z', reason: 'Boya' })
})

test('invalid worklist and staff rows are rejected', async () => {
  const bad = inventory(() => Response.json([{ bedId, label: 'B-1', wardId, wardName: 'S', since: 'x', overdue: 'yes' }]))
  await assert.rejects(bad.service.maintenance(signal))
  const staff = inventory(() => Response.json([{ id: staffId, displayName: 'Sentetik Hemşire', role: 'Nurse' }]))
  assert.deepEqual(await staff.service.maintenanceStaff(signal), [{ id: staffId, displayName: 'Sentetik Hemşire', role: 'Nurse' }])
  assert.equal(staff.calls[0].path, '/api/v1/beds/maintenance/staff')
  const noName = inventory(() => Response.json([{ id: staffId, displayName: ' ', role: 'Nurse' }]))
  await assert.rejects(noName.service.maintenanceStaff(signal))
})

test('the maintenance screen texts are translated', () => {
  for (const text of ['Beds under maintenance', 'Responsible person', 'Expected end date', 'Overdue', 'Finish maintenance',
    'Finish maintenance?', 'The expected end date can’t be in the past.', 'No beds are under maintenance.']) {
    assert.ok(tr[text], text)
  }
})
