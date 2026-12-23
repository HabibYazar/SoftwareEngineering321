import assert from 'node:assert/strict'
import test, { after } from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'
import { activityEvents, activityLimits } from '../src/admin/audit/activityReader.ts'
import { auditHours } from '../src/admin/audit/auditBuckets.ts'

const vite = await createServer({ server: { middlewareMode: true, watch: null }, appType: 'custom' })
after(() => vite.close())
const { AuditActivity } = await vite.ssrLoadModule('/src/admin/audit/AuditActivity.tsx')

const HOUR = 3_600_000, now = Date.parse('2026-12-21T13:37:00Z')
const signal = () => new AbortController().signal
const spread = (count, hours) => Array.from({ length: count }, (_, index) => now - Math.round((index + 0.5) / count * hours * HOUR))
const total = (hours, key) => hours.reduce((sum, hour) => sum + hour.counts[key], 0)

/** Gerçek uç gibi davranır: en yeni önce, gün süzgeci, sayfalar; her okuma yeni bir kayıt ekler. */
function auditServer(times, { onRead, extra = 0 } = {}) {
  const rows = times.map((time, index) => ({ id: index + 1, time }))
  let next = rows.length + 1, clock = now
  const sort = () => rows.sort((a, b) => a.time - b.time || a.id - b.id)
  const server = { reads: 0, rows, add(time) { rows.push({ id: next++, time }); sort() }, async search({ from, limit, offset }) {
    assert(limit <= 500 && offset <= 100_000)
    server.reads++
    for (let index = 0; index <= extra; index++) server.add(++clock)
    onRead?.(server)
    const match = rows.filter(row => row.time >= Date.parse(from + 'T00:00:00+03:00')).reverse()
    return { offset, limit, total: match.length, items: match.slice(offset, offset + limit).map(row => ({ id: row.id,
      occurredAt: new Date(row.time).toISOString(), action: 'RECORD_VIEW', category: 'DATA', result: ['SUCCESS', 'FAILURE', 'DENIED'][row.id % 3], username: 'private.name' })) }
  } }
  sort()
  return server
}

test('hours are hospital time and every event of the period falls in exactly one column', () => {
  const events = [['2026-12-20T13:37:01Z', 'SUCCESS'], ['2026-12-20T21:00:00Z', 'DENIED'], ['2026-12-21T13:37:00Z', 'FAILURE'], ['2026-12-21T13:00:00Z', 'NEW_CODE']]
    .map(([occurredAt, result]) => ({ occurredAt, result }))
  const hours = auditHours(events, now, null)
  assert.equal(hours.length, 25)
  assert.equal(hours[0].label, '16:00')
  assert.equal(hours.at(-1).label, '16:00')
  assert.equal(hours[0].counts.SUCCESS, 1)
  assert.equal(hours.find(hour => hour.label === '00:00').counts.DENIED, 1)
  assert.deepEqual([hours.at(-1).counts.FAILURE, hours.at(-1).counts.OTHER], [1, 1])
})

for (const count of [0, 499, 10_001, 25_000]) test(count + ' records are counted exactly while the reads add their own records', async () => {
  const times = spread(count, 30), server = auditServer(times, { extra: 3 })
  const { events, since } = await activityEvents(server, signal(), now)
  const inside = server.rows.filter(row => row.time > now - 24 * HOUR && row.time <= now)
  const hours = auditHours(events, now, since)
  assert.equal(since, null)
  assert.equal(events.length, inside.length)
  ;['SUCCESS', 'FAILURE', 'DENIED'].forEach((key, rest) => assert.equal(total(hours, key), inside.filter(row => row.id % 3 === rest).length))
  assert(server.reads <= activityLimits.requests)
})

test('older records of the same calendar day are not read', async () => {
  const server = auditServer([...spread(900, 24), ...Array.from({ length: 12_000 }, (_, index) => now - 24 * HOUR - 1000 - index * 1000)])
  assert.equal((await activityEvents(server, signal(), now)).events.length, 900)
  assert(server.reads <= 6, String(server.reads))
})

test('a refresh reads only what is new', async () => {
  const server = auditServer(spread(11_176, 23))
  await activityEvents(server, signal(), now)
  const reads = server.reads
  server.add(now - 2000)
  const { events } = await activityEvents(server, signal(), now + 60_000)
  assert.equal(server.reads - reads, 1)
  assert.equal(events.length, server.rows.filter(row => row.time > now + 60_000 - 24 * HOUR && row.time <= now + 60_000).length)
  assert.equal(new Set(events.map(event => event.id)).size, events.length)
})

test('a record that arrives between two pages is neither lost nor counted twice', async () => {
  let done = false
  const server = auditServer(spread(11_000, 23), { onRead(self) { if (self.reads === 6 && !done) { done = true; self.add(now - 12 * HOUR) } } })
  const { events, since } = await activityEvents(server, signal(), now)
  assert.equal(since, null)
  assert.equal(new Set(events.map(event => event.id)).size, 11_001)
  assert.equal(events.length, 11_001)
})

test('more records than the request limit are shown as incomplete hours', async () => {
  const server = auditServer(spread(40_000, 24)), { events, since } = await activityEvents(server, signal(), now)
  assert(since > now - 24 * HOUR && server.reads <= activityLimits.requests)
  const hours = auditHours(events, now, since)
  assert.equal(hours[0].complete, false)
  assert.equal(hours.at(-1).complete, true)
})

test('unauthorized and inconsistent answers are errors, not totals', async () => {
  for (const search of [async () => { throw new Error('403') }, async () => ({ offset: 0, total: 2, items: [] }), async () => ({ offset: 7, total: 1, items: [] })])
    await assert.rejects(activityEvents({ search }, signal(), now))
})

test('the chart shows counts by result and no names, and an error offers a retry', async () => {
  const data = { ...await activityEvents(auditServer(spread(30, 20)), signal(), now), now }
  const render = resource => renderToStaticMarkup(createElement(AuditActivity, { resource: { retry() {}, ...resource } }))
  const markup = render({ state: { status: 'success', data }, lastSuccess: { data } })
  for (const text of ['Activity in the Last 24 Hours', '30 events', 'Success', 'Failure', 'Denied']) assert(markup.includes(text), text)
  assert(!markup.includes('private.name') && !markup.includes('Other'))
  const failed = render({ state: { status: 'error', error: new Error('x') } })
  assert(failed.includes('could not be loaded') && failed.includes('Try again') && !failed.includes('Events by Result'))
  assert(render({ state: { status: 'success', data: { events: [], since: null, now } } }).includes('No audit events in the last 24 hours.'))
})
