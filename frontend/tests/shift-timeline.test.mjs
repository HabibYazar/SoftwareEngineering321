import assert from 'node:assert/strict'
import test, { after } from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'
import { partTimes, timelineParts, weekDates, weekStart } from '../src/admin/shifts/shiftWeek.ts'

const vite = await createServer({ server: { middlewareMode: true, watch: null }, appType: 'custom' })
after(() => vite.close())
const { WeekTimeline } = await vite.ssrLoadModule('/src/admin/shifts/WeekTimeline.tsx')
const shift = (id, startsAt, endsAt, more = {}) => ({ id, clinicianId: 'a', name: 'Dr. Ada', type: 'NIGHT', startsAt, endsAt, ...more })

test('a week runs from Monday to Sunday, also over a year change', () => {
  assert.equal(weekStart('2026-12-23'), '2026-12-21')
  assert.equal(weekStart('2026-12-27'), '2026-12-21')
  assert.equal(weekStart('2026-12-28'), '2026-12-28')
  assert.deepEqual(weekDates(weekStart('2027-01-01')), ['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02', '2027-01-03'])
})

test('shifts are placed in hospital time and cut only at the edges of the week', () => {
  const rows = [
    shift('inside', '2026-12-23T17:00:00Z', '2026-12-24T05:00:00Z'),
    shift('from-last-week', '2026-12-20T17:00:00Z', '2026-12-21T05:00:00Z'),
    shift('into-next-week', '2026-12-27T17:00:00Z', '2026-12-28T05:00:00Z'),
    shift('touches-start', '2026-12-20T05:00:00Z', '2026-12-20T21:00:00Z'),
    shift('touches-end', '2026-12-27T21:00:00Z', '2026-12-28T05:00:00Z'),
  ]
  const parts = timelineParts(rows, '2026-12-21')
  assert.deepEqual(parts.map(part => part.shift.id), ['from-last-week', 'inside', 'into-next-week'])
  const [before, inside, after] = parts
  assert.equal(before.offset, 0)
  assert.ok(Math.abs(before.size - 100 * 8 / 168) < 1e-9)
  assert.ok(Math.abs(inside.offset - 100 * 68 / 168) < 1e-9)
  assert.ok(Math.abs(after.offset + after.size - 100) < 1e-9)
  assert.deepEqual([before, inside, after].map(part => [part.startsBefore, part.endsAfter]), [[true, false], [false, false], [false, true]])
  assert.equal(partTimes(inside), '20:00–08:00')
  assert.equal(partTimes(before), '20 Dec 20:00–08:00')
  assert.equal(partTimes(after), '20:00–28 Dec 08:00')
})

test('the timeline names physician, department, type and times, and does not invent shifts', () => {
  const render = (rows, departments = new Map([['a', 'Cardiology']]), blocked = false) => renderToStaticMarkup(createElement(WeekTimeline,
    { rows, monday: '2026-12-21', today: '2026-12-23', departments, blocked, onEdit() {} }))
  const markup = render([shift('one', '2026-12-23T17:00:00Z', '2026-12-24T05:00:00Z')])
  assert.match(markup, /Dr\. Ada/)
  assert.match(markup, /Cardiology/)
  assert.match(markup, /aria-label="Edit shift: Dr\. Ada, Night, 23 Dec 2026, 20:00 – 24 Dec 2026, 08:00 \(12 h\)"/)
  assert.equal(markup.match(/aria-current="date"/g).length, 1)
  assert.match(render([shift('one', '2026-12-23T17:00:00Z', '2026-12-24T05:00:00Z')], new Map(), true), /Department not available.*disabled=""/)
  assert.match(render([]), /No shifts in this week/)
})
