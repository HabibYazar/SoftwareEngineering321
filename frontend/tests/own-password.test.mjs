import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import react from '@vitejs/plugin-react'
import { createServer } from 'vite'
import { createHttpAuthService, verifyRestoredHttpSession } from '../src/auth/httpAuthService.ts'
import { canAccessRoute, accountPasswordPath } from '../src/auth/routing.ts'
import { createAuthSession } from '../src/auth/session.ts'
import { isLoginResponse, roles } from '../src/auth/types.ts'

// US-01 (#341): temporary password flag, own password change client and the change screen.
const vite = await createServer({
  configFile: false, envFile: false, envPrefix: [], plugins: [react()],
  server: { middlewareMode: true, hmr: false, ws: false, watch: null },
  optimizeDeps: { noDiscovery: true, include: [] },
})
after(() => vite.close())

const token = 'synthetic-token-341'
const login = { accessToken: token, tokenType: 'Bearer', role: 'Nurse', expiresAt: new Date(Date.now() + 60_000).toISOString() }

test('the login flag is accepted, kept across a reload and cleared after the change', async () => {
  assert.equal(isLoginResponse({ ...login, passwordChangeRequired: true }), true)
  assert.equal(isLoginResponse({ ...login, passwordChangeRequired: 'yes' }), false)
  const store = new Map()
  const storage = { getItem: key => store.get(key) ?? null, setItem: (key, value) => store.set(key, value), removeItem: key => store.delete(key) }
  const session = createAuthSession(storage)
  session.update({ ...login, passwordChangeRequired: true })
  assert.equal(createAuthSession(storage).getSnapshot().session.passwordChangeRequired, true)
  const active = session.getSnapshot().session
  session.setPasswordChangeRequired(active, false)
  assert.equal(session.getSnapshot().session.passwordChangeRequired, undefined)
  assert.equal(session.getSnapshot().session.accessToken, token)
  assert.equal(createAuthSession(storage).getSnapshot().session.passwordChangeRequired, undefined)
  assert.doesNotMatch([...store.values()].join(), /Pass/)
})

test('a restored session reads the temporary-password flag from the server', async () => {
  const session = createAuthSession()
  session.update(login)
  await verifyRestoredHttpSession(session, async () => Response.json({ username: 'x', role: 'Nurse', expiresAt: login.expiresAt,
    permissions: ['WARD_OCCUPANCY_VIEW'], passwordChangeRequired: true }))
  assert.equal(session.getSnapshot().session.passwordChangeRequired, true)
})

test('the change request sends both passwords only in a PUT body and maps every outcome', async () => {
  const calls = []
  const answer = { status: 204 }
  const service = createHttpAuthService(async (path, init) => {
    calls.push([path, init.method, init.headers.Authorization, JSON.parse(init.body)])
    return answer.body ? Response.json(answer.body, { status: answer.status }) : new Response(null, { status: answer.status })
  })
  const change = { currentPassword: 'synthetic-Temp-Pass-01', newPassword: 'synthetic-Chosen-Pass-02' }
  await service.changePassword(token, change)
  assert.deepEqual(calls, [['/api/v1/auth/password', 'PUT', 'Bearer ' + token, change]])
  const outcomes = [
    [{ status: 400, body: { code: 'CURRENT_PASSWORD_INVALID' } }, 'current'],
    [{ status: 400, body: { code: 'VALIDATION_FAILED', errors: [{ field: 'newPassword' }] } }, 'rules'],
    [{ status: 401, body: { code: 'UNAUTHENTICATED' } }, 'session'],
    [{ status: 503, body: { code: 'INTEGRATION_PENDING' } }, 'server'],
  ]
  for (const [response, code] of outcomes) {
    Object.assign(answer, response)
    await assert.rejects(service.changePassword(token, change), error => error.code === code && !error.message.includes('Pass-0'))
  }
  const offline = createHttpAuthService(async () => { throw new TypeError('offline') })
  await assert.rejects(offline.changePassword(token, change), { code: 'network' })
})

test('every role may open the change screen and the rules match the server', async () => {
  for (const role of roles) assert.equal(canAccessRoute(accountPasswordPath, role), true)
  assert.equal(canAccessRoute(accountPasswordPath, null), false)
  const { passwordRuleError } = await vite.ssrLoadModule('/src/auth/ChangePasswordPage.tsx')
  assert.equal(passwordRuleError('old-password-1', 'short', 'short').field, 'next')
  assert.match(passwordRuleError('old-password-1', 'ş'.repeat(37), 'ş'.repeat(37)).message, /72 bytes/)
  assert.match(passwordRuleError('same-password-1', 'same-password-1', 'same-password-1').message, /different/)
  assert.deepEqual(passwordRuleError('old-password-1', 'new-password-12', 'new-password-13').field, 'confirmation')
  assert.equal(passwordRuleError('old-password-1', 'new-password-12', 'new-password-12'), null)
})

test('the forced screen offers only the change and sign-out', async () => {
  const { AuthProvider } = await vite.ssrLoadModule('/src/auth/AuthProvider.tsx')
  const { ChangePasswordPage } = await vite.ssrLoadModule('/src/auth/ChangePasswordPage.tsx')
  const session = createAuthSession()
  session.update({ ...login, passwordChangeRequired: true })
  const service = { login: async () => login, logout: async () => {}, changePassword: async () => {} }
  const html = renderToStaticMarkup(createElement(AuthProvider, { service, session },
    createElement(ChangePasswordPage, { forced: true })))
  assert.match(html, /Change your temporary password/)
  assert.match(html, /autoComplete|autocomplete="current-password"/)
  assert.match(html, /Sign out/)
  assert.doesNotMatch(html, /href="#\//)
})
