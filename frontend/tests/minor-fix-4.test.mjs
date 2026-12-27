import assert from 'node:assert/strict'
import test, { after } from 'node:test'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'
import { byWorkload } from '../src/analytics/model.ts'
import { noticeLifetime } from '../src/components/notice.ts'
import { tr } from '../src/i18n/tr.ts'
import { httpJson } from '../src/sprintWorkflows/http.ts'

const vite = await createServer({ server: { middlewareMode: true, watch: null }, appType: 'custom' })
after(() => vite.close())
const id = '11111111-1111-4111-8111-111111111111'

test('#313 a taken ward or bed name says so in both languages', async () => {
  const text = (path, method, field, code, status = 400, problem = 'VALIDATION_FAILED') =>
    httpJson(async () => Response.json({ status, code: problem, errors: field && [{ field, code, message: 'private detail' }] }, { status }), path, { method })
      .then(() => assert.fail('must be rejected'), error => error.message)
  const ward = 'That ward name is already used.', bed = 'This ward already has a bed with that label.'
  for (const code of ['Unique', 'DUPLICATE']) {
    assert.equal(await text('/wards', 'POST', 'name', code), ward)
    assert.equal(await text('/wards/' + id, 'PUT', 'name', code), ward)
    assert.equal(await text('/wards/' + id + '/beds', 'POST', 'label', code), bed)
    assert.equal(await text('/beds/' + id, 'PUT', 'label', code), bed)
  }
  for (const message of [ward, bed]) assert.ok(tr[message] && tr[message] !== message, message)

  // Every other refusal keeps its own message.
  const rejected = /server rejected these details/
  for (const code of ['NotBlank', 'Size']) assert.match(await text('/wards', 'POST', 'name', code), rejected)
  assert.match(await text('/wards/' + id + '/department', 'PUT', 'name', 'Unique'), rejected)
  assert.match(await text('/facility/buildings', 'POST', 'name', 'Unique'), rejected)
  assert.match(await text('/wards', 'POST', undefined, undefined, 409, 'CONFLICT'), /availability has changed/)
  assert.match(await text('/beds/' + id, 'PUT', undefined, undefined, 409, 'CONCURRENT_UPDATE'), /Reload before saving/)
  assert.match(await text('/wards/' + id, 'PUT', undefined, undefined, 409, 'BED_STATUS_CONFLICT'), /cannot be closed/)
  assert.match(await text('/wards', 'POST', undefined, undefined, 403, 'ACCESS_DENIED'), /do not have permission/)
})

test('#339 Department Workload is ordered by the number it shows', async () => {
  const row = (department, total, cancelled = 0) => ({ departmentId: department, department, total, cancelled,
    scheduled: 0, waiting: 0, inExamination: 0, completed: total - cancelled, noShow: 0 })
  // The server order: without the cancelled appointments 79 comes before 80.
  const departments = [row('Nöroloji', 100), row('Kardiyoloji', 79, 1), row('Ortopedi', 80, 10), row('Üroloji', 9), row('Çocuk', 9), row('Cerrahi', 9, 9)]
  const expected = ['Nöroloji', 'Ortopedi', 'Kardiyoloji', 'Cerrahi', 'Çocuk', 'Üroloji']
  const names = rows => rows.map(item => item.department)
  assert.deepEqual(names(byWorkload(departments)), expected)
  assert.deepEqual(names(byWorkload(departments.toReversed())), expected, 'equal totals do not depend on the response order')
  assert.equal(departments[1].department, 'Kardiyoloji', 'the response is not changed')

  const { overviewCards } = await vite.ssrLoadModule('/src/pages/HospitalOverviewCards.tsx')
  const total = row('', 286, 20)
  const card = overviewCards({ appointments: { scope: 'ALL', today: total, range: total, daily: [], departments }, alerts: [] }, null)
    .find(item => item.key === 'workload')
  assert.deepEqual(card.props.table.rows.map(cells => cells[0]), expected)
  const chart = renderToStaticMarkup(card.props.children({ expanded: true, hidden: new Set(), toggle() {} }))
  assert.deepEqual([...chart.matchAll(/<li[^>]*aria-label="([^:]+):/g)].map(match => match[1]), expected)
})

test('success notices close by themselves; warnings and errors stay', () => {
  assert.equal(noticeLifetime('warning', 'Saved'), null)
  assert.equal(noticeLifetime('error', 'Saved'), null)
  const short = noticeLifetime('success', 'Saved.'), long = noticeLifetime('success', 'x'.repeat(150))
  assert.ok(short >= 5000 && short < long && long <= 15000)
})
