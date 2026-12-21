import assert from 'node:assert/strict'
import test, { after } from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'
import { headerRefreshForScope } from '../src/components/refresh.ts'

const vite = await createServer({
  cacheDir: 'node_modules/.vite-refresh-controls',
  optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true, watch: null }, appType: 'custom',
})
after(() => vite.close())
const { NavigationControls } = await vite.ssrLoadModule('/src/components/NavigationControls.tsx')
const { RefreshControl } = await vite.ssrLoadModule('/src/components/refreshFeedback.tsx')
const noop = () => {}

function header(control) {
  const markup = renderToStaticMarkup(createElement(NavigationControls, {
    canGoBack: false, canGoForward: false, onBack: noop, onForward: noop,
    onRefresh: control?.onRefresh, refreshDisabled: control?.disabled, refreshing: control?.refreshing,
  }))
  return Array.from(markup.matchAll(/<button\b.*?<\/button>/g)).at(-1)[0]
}

test('a refresh-ready workflow supplies the header action even without a versioned route handler', () => {
  const scope = {}
  let calls = 0
  const controls = { onRefresh: () => { calls++ }, disabled: false, refreshing: false }
  const bound = headerRefreshForScope(scope, { scope, controls })
  assert.doesNotMatch(header(bound), /disabled|button-spinner/)
  assert.match(header(bound), /Refresh/)
  bound.onRefresh()
  assert.equal(calls, 1)
})

test('page and header only show Refreshing while the shared manual action is pending', () => {
  const scope = {}
  const lastSuccess = { timestamp: Date.parse('2026-12-17T12:00:00Z') }
  for (const pending of [true, false]) {
    const controls = { onRefresh: noop, disabled: pending, refreshing: pending }
    const shared = header(headerRefreshForScope(scope, { scope, controls }))
    const local = renderToStaticMarkup(createElement(RefreshControl, {
      label: 'Refresh occupancy', pending, refreshing: pending, lastSuccess, onRefresh: noop,
    }))
    for (const markup of [shared, local]) {
      assert.equal(/disabled=/.test(markup), pending)
      assert.equal(/button-spinner/.test(markup), pending)
      assert.equal(markup.includes('Refreshing…'), pending)
    }
    assert.match(local, /dateTime="2026-12-17T12:00:00.000Z"/i)
  }
})

test('an obsolete route or session registration cannot lock or enable the current header', () => {
  const oldPage = { scope: {}, controls: { onRefresh: noop, disabled: true, refreshing: true } }
  const current = {}
  assert.match(header(headerRefreshForScope(current, oldPage)), /disabled=/)
  assert.doesNotMatch(header(headerRefreshForScope(current, oldPage)), /button-spinner/)
  const restored = { onRefresh: noop, disabled: false, refreshing: false }
  assert.doesNotMatch(header(headerRefreshForScope(current, oldPage, restored)), /disabled|button-spinner/)
})

test('loading the initial data or a legitimate page restriction disables the control without a manual spinner', () => {
  assert.match(header({ onRefresh: noop, disabled: true, refreshing: false }), /disabled=/)
  for (const reason of [{ pending: true }, { pending: false, disabled: true }]) {
    const markup = renderToStaticMarkup(createElement(RefreshControl, {
      label: 'Refresh schedule', refreshing: false, onRefresh: noop, ...reason,
    }))
    assert.match(markup, /disabled=/)
    assert.doesNotMatch(markup, /button-spinner/)
  }
})
