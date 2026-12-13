import assert from 'node:assert/strict'
import test from 'node:test'
import { createAuthSession } from '../src/auth/session.ts'

const key = 'hms.community.session.v1'
const valid = () => ({
  accessToken: 'synthetic-only-token', tokenType: 'Bearer', role: 'Physician',
  expiresAt: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
})

function fakeStorage() {
  const data = new Map()
  return {
    getItem: name => data.get(name) ?? null,
    setItem: (name, value) => data.set(name, value),
    removeItem: name => data.delete(name),
  }
}

test('HTTP session survives page reload within the same browser tab', () => {
  const storage = fakeStorage()
  const firstPage = createAuthSession(storage)
  const login = valid()
  firstPage.update(login)
  assert.equal(JSON.parse(storage.getItem(key)).accessToken, login.accessToken)
  const reloadedPage = createAuthSession(storage)
  assert.deepEqual(reloadedPage.getSnapshot().session, login)
  reloadedPage.update(null, 'You have signed out.')
  assert.equal(storage.getItem(key), null)
  assert.equal(createAuthSession(storage).getSnapshot().session, null)
})

test('expired, malformed and invalid-role sessions do not survive reload', () => {
  for (const value of [
    { ...valid(), expiresAt: new Date(Date.now() - 1000).toISOString() },
    { ...valid(), role: 'UnauthorizedRole' },
    { ...valid(), tokenType: 'Basic' },
    '{bad json',
  ]) {
    const storage = fakeStorage()
    storage.setItem(key, typeof value === 'string' ? value : JSON.stringify(value))
    assert.equal(createAuthSession(storage).getSnapshot().session, null)
    assert.equal(storage.getItem(key), null)
  }
})

test('expired or revoked session is removed, but stale 401 cannot clear a new login', () => {
  const storage = fakeStorage()
  const session = createAuthSession(storage)
  session.update(valid())
  const oldSnapshot = session.getSnapshot()
  const next = { ...valid(), accessToken: 'new-synthetic-token' }
  session.update(next)
  session.expire(oldSnapshot)
  assert.deepEqual(createAuthSession(storage).getSnapshot().session, next)
  session.expire(session.getSnapshot())
  assert.equal(storage.getItem(key), null)
})

test('optional storage failures never prevent memory-based login', () => {
  const brokenStorage = {
    getItem: () => { throw new Error('blocked') },
    setItem: () => { throw new Error('blocked') },
    removeItem: () => { throw new Error('blocked') },
  }
  const session = createAuthSession(brokenStorage)
  session.update(valid())
  assert.equal(session.getSnapshot().session.role, 'Physician')
  session.update(null)
  assert.equal(session.getSnapshot().session, null)
})

test('without storage, tests and mock sessions remain memory-only', () => {
  const session = createAuthSession()
  session.update(valid())
  assert.equal(createAuthSession().getSnapshot().session, null)
})
