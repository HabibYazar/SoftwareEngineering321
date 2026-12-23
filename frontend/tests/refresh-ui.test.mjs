import assert from 'node:assert/strict'
import test, { after } from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'
import { refreshPermissions } from '../src/auth/currentSession.ts'
import { createAuthSession } from '../src/auth/session.ts'
import { workflowRoutes } from '../src/auth/routing.ts'
import { combinedStatus, refreshOutcome } from '../src/components/refresh.ts'

const vite = await createServer({ server: { middlewareMode: true, watch: null }, appType: 'custom' })
after(() => vite.close())

test('a refresh of several resources waits for all of them and fails when one fails', () => {
  assert.equal(combinedStatus(['success', 'loading', 'error']), 'loading')
  assert.equal(combinedStatus(['success', 'error', 'success']), 'error')
  assert.equal(combinedStatus(['success', 'unavailable']), 'success')
  assert.equal(combinedStatus(['unavailable', 'success']), 'success', 'the lists refresh before a doctor is chosen')
  assert.equal(combinedStatus(['unavailable', 'unavailable']), 'unavailable')
  const request = { load: () => {}, revision: 0, attempt: 1 }
  assert.equal(refreshOutcome(request, request, combinedStatus(['success', 'loading'])), 'pending')
  assert.equal(refreshOutcome(request, { ...request, load: () => {} }, 'success'), 'cancelled', 'an older filter never reports success')
})

test('the access check reports success only after the server answered', async () => {
  const session = createAuthSession()
  session.update({ accessToken: 'synthetic-refresh-token', tokenType: 'Bearer', role: 'LabTechnician', expiresAt: new Date(Date.now() + 60_000).toISOString() }, '', [])
  const answer = (status, body) => async () => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
  assert.equal(await refreshPermissions(session, answer(200, { role: 'LabTechnician', permissions: ['LAB_WORKLIST_VIEW'] })), true)
  assert.deepEqual(session.getSnapshot().permissions, ['LAB_WORKLIST_VIEW'])
  assert.equal(await refreshPermissions(session, answer(503, {})), false)
  assert.equal(await refreshPermissions(session, async () => { throw new TypeError('offline') }), false)
  assert.equal(await refreshPermissions(session, answer(401, {})), false)
  assert.equal(session.getSnapshot().session, null)
})

test('every page heading keeps its name, description and menu icon', async () => {
  const { PageHeading } = await vite.ssrLoadModule('/src/components/PageHeading.tsx')
  for (const route of workflowRoutes) {
    const html = renderToStaticMarkup(createElement(PageHeading, { path: route.path }))
    assert.match(html, /<h1 id="page-title" tabindex="-1">/i)
    assert.ok(html.includes(route.label) && html.includes(route.description.replaceAll('&', '&amp;')), route.path)
    assert.match(html, /class="heading-icon"><svg/)
  }
})

test('the search picture is local and its example shows letters matching the start of a name', async () => {
  const { SearchIllustration } = await vite.ssrLoadModule('/src/patients/search/SearchIllustration.tsx')
  const html = renderToStaticMarkup(createElement(SearchIllustration))
  assert.match(html, /^<svg[^>]*role="img" aria-label="Example: typing ser finds Servet and Sermet"/)
  assert.match(html, />ser<\/text>/)
  assert.match(html, />Ser<\/tspan>vet<\/text>/)
  assert.doesNotMatch(html, /https?:|<image|href=/)
})

test('the search picture belongs to the name search and not to T.C. Kimlik No', async () => {
  const { readFile } = await import('node:fs/promises')
  const page = await readFile(new URL('../src/patients/search/PatientSearchPage.tsx', import.meta.url), 'utf8')
  assert.match(page, /\{mode === 'name' && <SearchIllustration \/>\}\s*\{mode === 'name' && !patientSearchMockEnabled && <label className="patient-prefix-option">/)
})
