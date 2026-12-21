import assert from 'node:assert/strict'
import test from 'node:test'
import { createAuthSession } from '../src/auth/session.ts'
import { createAuthorizedRequest } from '../src/auth/authorizedRequest.ts'
import { createMockAuthService, isStoredDemoSession } from '../src/auth/mockAuthService.ts'
import { verifyRestoredHttpSession } from '../src/auth/httpAuthService.ts'
import { resolvePath } from '../src/auth/routing.ts'

const demoKey = 'hms.community.demo-session.v1'
const httpKey = 'hms.community.session.v1'
const demo = storage => createAuthSession(storage, true, isStoredDemoSession)

function tabStorage() {
  const values = new Map()
  return {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: key => values.delete(key),
  }
}

async function demoLogin() {
  const username = 'admin.demo'
  const login = await createMockAuthService(0).login({ username, password: 'DemoOnly!321' })
  return { ...login, username }
}

function httpLogin() {
  return {
    accessToken: 'test-http-token', tokenType: 'Bearer', role: 'CleaningStaff',
    expiresAt: new Date(Date.now() + 60_000).toISOString(),
  }
}

test('demo reload restores only tab session fields, retains authorized routes and never sends HTTP credentials', async () => {
  const storage = tabStorage()
  const first = demo(storage)
  const login = await demoLogin()
  first.update({ ...login, password: 'never persist', note: 'unsaved clinical note' })
  assert.deepEqual(JSON.parse(storage.getItem(demoKey)), login)
  const reloaded = demo(storage)
  assert.deepEqual(reloaded.getSnapshot().session, login)
  assert.equal(resolvePath('/admin/staff', reloaded.getSnapshot().session.role), '/admin/staff')
  assert.equal(resolvePath('/schedule/today', reloaded.getSnapshot().session.role), '/schedule/today')
  assert.equal(resolvePath('/home/Physician', reloaded.getSnapshot().session.role), '/home/Administrator')
  const request = createAuthorizedRequest(reloaded, 'viewDoctors', () => assert.fail('Demo sent HTTP credentials'))
  assert.equal((await request('/api/v1/departments')).status, 403)
})

test('demo and HTTP keys stay independent across login, logout and reload', async () => {
  const storage = tabStorage()
  const login = await demoLogin()
  demo(storage).update(login)
  assert.equal(createAuthSession(storage).getSnapshot().session, null)
  const http = httpLogin()
  createAuthSession(storage).update(http)
  demo(storage).update(null)
  assert.equal(storage.getItem(demoKey), null)
  assert.equal(demo(storage).getSnapshot().session, null)
  assert.deepEqual(createAuthSession(storage).getSnapshot().session, http)
  demo(storage).update(login)
  createAuthSession(storage).update(null)
  assert.deepEqual(demo(storage).getSnapshot().session, login)
})

test('demo reload rejects corrupted, expired, cross-mode and mismatched identity records', async () => {
  const original = await demoLogin()
  for (const raw of ['{bad json', ...[
    { ...original, expiresAt: new Date(Date.now() - 1).toISOString() },
    { ...original, expiresAt: new Date(Date.now() + 9 * 3_600_000).toISOString() },
    { ...original, role: 'Physician' }, { ...original, username: 'constructor' },
    { ...original, username: undefined }, httpLogin(),
  ].map(value => JSON.stringify(value))]) {
    const storage = tabStorage()
    storage.setItem(demoKey, raw)
    assert.equal(demo(storage).getSnapshot().session, null)
    assert.equal(storage.getItem(demoKey), null)
  }
  const storage = tabStorage()
  storage.setItem(httpKey, JSON.stringify(original))
  assert.equal(createAuthSession(storage).getSnapshot().session, null)
  assert.equal(storage.getItem(httpKey), null)
})

test('demo login works without storage, and sign-out clears the value when removeItem is blocked', async () => {
  const login = await demoLogin()
  const deny = () => { throw new Error('Storage blocked') }
  const blocked = { getItem: deny, setItem: deny, removeItem: deny }
  const inMemory = demo(blocked)
  inMemory.update(login)
  assert.equal(inMemory.getSnapshot().session.role, 'Administrator')
  assert.equal(demo(blocked).getSnapshot().session, null)

  const storage = { ...tabStorage(), removeItem: deny }
  const page = demo(storage)
  page.update(login)
  page.update(null)
  assert.equal(demo(storage).getSnapshot().session, null)
})

test('HTTP restoration validates the existing token without renewing it and reads the current role permissions', async () => {
  for (const permissions of [[], ['BED_CLEANING_COMPLETE']]) {
    const storage = tabStorage()
    const login = httpLogin()
    createAuthSession(storage).update(login)
    const page = createAuthSession(storage)
    await verifyRestoredHttpSession(page, async (input, options) => {
      assert.equal(input, '/api/v1/auth/session')
      assert.equal(options.method ?? 'GET', 'GET')
      assert.equal(options.headers.Authorization, 'Bearer ' + login.accessToken)
      assert.equal(options.cache, 'no-store')
      assert.equal(options.redirect, 'error')
      return Response.json({ username: 'synthetic.cleaner', role: login.role, expiresAt: login.expiresAt, permissions })
    })
    assert.deepEqual(page.getSnapshot().session, login)
    // İzinler menü içindir; sekme saklamasına yazılmaz.
    assert.deepEqual(page.getSnapshot().permissions, permissions)
    assert.deepEqual(JSON.parse(storage.getItem(httpKey)), login)
  }
})

test('HTTP restoration refuses revoked, invalid and unverified tokens before the app starts', async () => {
  for (const probe of [
    async () => new Response(null, { status: 401 }),
    async () => new Response(null, { status: 403 }),
    async () => new Response('<html></html>', { headers: { 'Content-Type': 'text/html' } }),
    async () => new Response(null, { status: 503 }),
    async () => { throw new TypeError('offline') },
    // Belirteç başka bir role aitse (rol değişmiş) oturum geri yüklenmez.
    async () => Response.json({ username: 'synthetic.cleaner', role: 'Nurse', expiresAt: httpLogin().expiresAt, permissions: [] }),
    async () => Response.json({ username: 'synthetic.cleaner', role: 'CleaningStaff', expiresAt: httpLogin().expiresAt, permissions: ['bad code'] }),
  ]) {
    const storage = tabStorage()
    createAuthSession(storage).update(httpLogin())
    const page = createAuthSession(storage)
    await verifyRestoredHttpSession(page, probe)
    assert.equal(page.getSnapshot().session, null)
    assert.equal(storage.getItem(httpKey), null)
  }
})

test('a failed HTTP restoration check cannot clear a newer authenticated session', async () => {
  const page = createAuthSession()
  page.update(httpLogin())
  const newer = { ...httpLogin(), accessToken: 'replacement-http-token' }
  await verifyRestoredHttpSession(page, async () => {
    page.update(newer)
    return new Response(null, { status: 401 })
  })
  assert.deepEqual(page.getSnapshot().session, newer)
})
