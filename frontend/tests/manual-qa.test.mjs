import assert from 'node:assert/strict'
import test from 'node:test'
import { createMockStaffManagementService } from '../src/admin/staff/mockStaffManagementService.ts'
import { demoPermissions } from '../src/admin/staff/model.ts'
import { createAuthSession } from '../src/auth/session.ts'
import { createConfirmationRequest } from '../src/components/confirmation.ts'
import { refreshOutcome } from '../src/components/refresh.ts'
import { startResourceRequest } from '../src/components/resourceRequest.ts'

const options = { title: 'Deactivate account?', description: 'Change its access.', action: 'Deactivate', danger: true }

test('dismissal never runs a queued action and a confirmed action runs once', () => {
  let calls = 0
  const cancelled = createConfirmationRequest(options, {}, () => true, () => calls++)
  cancelled.finish(false)
  cancelled.finish(true)
  assert.equal(calls, 0)
  const confirmed = createConfirmationRequest(options, {}, () => true, () => calls++)
  confirmed.finish(true)
  confirmed.finish(true)
  assert.equal(calls, 1)
})

test('a queued confirmation is invalidated as soon as the underlying session changes', () => {
  const session = createAuthSession()
  const profile = { username: 'admin.demo', accessToken: 'test-token', role: 'Administrator',
    tokenType: 'Bearer', expiresAt: '2099-01-01T00:00:00Z' }
  session.update(profile)
  const signedIn = session.getSnapshot()
  let calls = 0
  const request = createConfirmationRequest(options, {}, () => session.getSnapshot() === signedIn, () => calls++)
  session.expire(signedIn)
  session.update({ ...profile })
  request.finish(true)
  assert.equal(calls, 0)
})

test('demo protection uses the current session username and allows other supported profile changes', async () => {
  let signedInAs = 'BACKUP-ADMIN.DEMO'
  const service = createMockStaffManagementService(() => signedInAs)
  const { staff } = await service.list()
  const own = staff.find(person => person.username === 'backup-admin.demo')
  const other = staff.find(person => person.username === 'admin.demo')
  await service.save({ ...own, displayName: other.displayName }, own.id)
  await assert.rejects(service.setActive(own.id, false), /signed-in/)
  await assert.rejects(service.save({ ...own, role: 'Receptionist' }, own.id), /signed-in/)
  await assert.rejects(service.save({ ...own, username: 'ADMIN.DEMO' }, own.id), /already exists/)
  await service.save({ ...own, username: 'renamed.demo' }, own.id)
  assert.equal((await service.list()).staff.find(person => person.id === own.id).username, 'renamed.demo')
  await assert.rejects(service.setActive(own.id, false), /signed-in/)
  signedInAs = 'RENAMED.DEMO'
  await service.setActive(other.id, false)
  await assert.rejects(service.setActive(own.id, false), /At least one active/)
  signedInAs = null
  await assert.rejects(service.setActive(other.id, true), /Sign in/)
})

test('Administrator grants remain locked and the reset request has no credential effect', async () => {
  const service = createMockStaffManagementService()
  const before = await service.list()
  for (const permission of Object.keys(demoPermissions)) {
    await assert.rejects(service.setPermission('Administrator', permission, false), /locked/)
  }
  await service.requestPasswordReset(before.staff[0].id)
  assert.deepEqual(await service.list(), before)
})

test('only the active manual refresh can yield a success or failure notification', () => {
  const load = () => null
  const request = { load, revision: 2, attempt: 3 }
  assert.equal(refreshOutcome(request, request, 'loading'), 'pending')
  assert.equal(refreshOutcome(request, request, 'success'), 'success')
  assert.equal(refreshOutcome(request, request, 'error'), 'error')
  assert.equal(refreshOutcome(request, request, 'unavailable'), 'cancelled')
  assert.equal(refreshOutcome(request, { ...request, revision: 3 }, 'success'), 'cancelled')
  assert.equal(refreshOutcome(request, { ...request, attempt: 4 }, 'success'), 'cancelled')
  assert.equal(refreshOutcome(request, { ...request, load: () => null }, 'success'), 'cancelled')
})

test('an aborted resource cannot publish a late response even when the transport ignores cancellation', async () => {
  let resolve
  const pending = new Promise(settle => { resolve = settle })
  const responses = []
  const abort = startResourceRequest(() => pending, response => responses.push(response))
  abort()
  resolve('late data')
  await pending
  assert.deepEqual(responses, [])
})
