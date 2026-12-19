import assert from 'node:assert/strict'
import test from 'node:test'
import { createHttpWardService } from '../src/wards/httpWardService.ts'
import { createAuthorizedRequest } from '../src/auth/authorizedRequest.ts'
import { createAuthSession } from '../src/auth/session.ts'
import { wardStatusCounts } from '../src/sprintWorkflows/model.ts'

const id = n => '00000000-0000-4000-8000-' + String(n).padStart(12, '0')
const statusChangedAt = '2026-12-19T12:30:00Z'
const ward = { id: id(1), name: 'Demo Kuzey Servisi', active: true, total: 4,
  statusCounts: { OCCUPIED: 1, AVAILABLE: 1, CLEANING: 1, OUT_OF_SERVICE: 1 },
  beds: [
    { id: id(2), label: 'K-01', occupied: true, status: 'OCCUPIED', statusChangedAt, version: 1 },
    { id: id(3), label: 'K-02', occupied: false, status: 'AVAILABLE', statusChangedAt, version: 0 },
    { id: id(4), label: 'K-03', occupied: false, status: 'CLEANING', statusChangedAt, version: 2 },
    { id: id(5), label: 'K-04', occupied: false, status: 'OUT_OF_SERVICE', statusChangedAt,
      statusReason: 'Synthetic maintenance', version: 4 },
  ],
}
function sessionFor(role) {
  const session = createAuthSession()
  session.update({ role, tokenType: 'Bearer', accessToken: 'synthetic-token', expiresAt: '2099-01-01T00:00:00Z' })
  return session
}

test('ward HTTP API reads the authorized persisted bed census', async () => {
  const session = sessionFor('Administrator')
  let calls = 0
  const request = createAuthorizedRequest(session, 'viewWardDemo', async (url, options) => {
    ++calls
    assert.equal(url, '/api/v1/wards')
    assert.equal(options.headers.get('Authorization'), 'Bearer synthetic-token')
    assert.equal(options.cache, 'no-store')
    return Response.json([ward])
  })
  const service = createHttpWardService(request)
  const [result] = await service.list(new AbortController().signal)
  assert.equal(result.id, ward.id)
  assert.deepEqual(wardStatusCounts(result), ward.statusCounts)
  assert.equal(result.beds[2].status, 'CLEANING')
  assert.equal(result.beds[3].reason, 'Synthetic maintenance')
  assert.equal(calls, 1)
})

test('unauthorized staff never reach the ward HTTP transport', async () => {
  let calls = 0
  const request = createAuthorizedRequest(sessionFor('CleaningStaff'), 'viewWardDemo', async () => {
    ++calls
    return Response.json([ward])
  })
  await assert.rejects(createHttpWardService(request).list(new AbortController().signal), { code: '403' })
  assert.equal(calls, 0)
})

test('ward HTTP API rejects malformed, duplicate or synthetic-id data', async () => {
  for (const data of [
    { message: 'not a list' },
    [{ ...ward, id: 'demo-ward-1' }],
    [{ ...ward, beds: [{ id: id(2), label: 'K-01', occupied: 'yes' }] }],
    [ward, ward],
    [{ ...ward, statusCounts: { ...ward.statusCounts, AVAILABLE: 3 } }],
    [{ ...ward, beds: ward.beds.map(bed => bed.status === 'AVAILABLE' ? { ...bed, id: ward.beds[0].id } : bed) }],
  ]) {
    const service = createHttpWardService(async () => Response.json(data))
    await assert.rejects(service.list(new AbortController().signal), { code: 'response' })
  }
})
