import assert from 'node:assert/strict'
import { test } from 'node:test'
import { previewWeeklyHours } from '../src/admin/hours/weeklyPreview.ts'
import { patientPrefixSearch } from '../src/patients/search/model.ts'

test('patient token-prefix search uses a complete substring anchor and Turkish casing', () => {
  const prefix = patientPrefixSearch('  ış   Gür   ME ')
  assert.equal(prefix.anchor, 'Gür')
  assert.equal(prefix.matches({ firstName: 'Mehmet IŞIL', lastName: 'Gürel' }), true)
  assert.equal(prefix.matches({ firstName: 'Mehmet IŞIL', lastName: 'Özgürel' }), false)
  assert.equal(prefix.matches({ firstName: 'Mehmet İŞIL', lastName: 'Gürel' }), false)
  assert.equal(patientPrefixSearch('Gür Gür').matches({ firstName: 'Mehmet', lastName: 'Gürel' }), false)
})

test('date-range working-hours preview repeats the weekly pattern over a leap day', () => {
  const thursday = { day: 'Thursday', start: '09:00', end: '12:00' }
  const rows = previewWeeklyHours([thursday], '2024-02-28', '2024-03-07')
  assert.equal(rows.length, 9)
  assert.deepEqual(rows[1], { date: '2024-02-29', day: 'Thursday', ranges: [thursday] })
  assert.deepEqual(rows[2], { date: '2024-03-01', day: 'Friday', ranges: [] })
  assert.deepEqual(rows[8], { date: '2024-03-07', day: 'Thursday', ranges: [thursday] })
})

test('date-range working-hours preview accepts 42 inclusive days and rejects invalid ranges', () => {
  assert.equal(previewWeeklyHours([], '2026-01-01', '2026-02-11').length, 42)
  assert.equal(previewWeeklyHours([], '2026-01-01', '2026-02-12'), null)
  assert.equal(previewWeeklyHours([], '2026-01-02', '2026-01-01'), null)
  assert.equal(previewWeeklyHours([], '2026-02-30', '2026-03-01'), null)
})
