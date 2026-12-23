import assert from 'node:assert/strict'
import test, { after } from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'
import { calendarDays, changeSummary, closeStep, dayText, discardDraft, draftProblem, editDraft, isChanged, startDraft, timeProblem, totalMinutes, undoDraft } from '../src/admin/hours/hoursDraft.ts'
import { addBreak, copyToWeekdays, drawnRange, freeRange, mergeOverlaps, moveRange, overlapPairs, resizeRange, toggleRepeat } from '../src/admin/hours/weekEdit.ts'

const range = (day, start, end) => ({ day, start, end })
const saved = [range('Monday', '09:00', '12:00'), range('Monday', '13:00', '17:00'), range('Wednesday', '09:00', '17:00')]
const starts = draft => draft.ranges[2].start

test('drags are undone one at a time and an earlier manual edit survives', () => {
  let draft = editDraft(startDraft(saved), resizeRange(saved, 2, 'end', 60), 'manual')
  for (const by of [-60, 120, 60, 60]) draft = editDraft(draft, moveRange(draft.ranges, 2, by), 'calendar')
  assert.equal(starts(draft), '12:00')
  const seen = []
  for (let step = 0; step < 4; step++) { draft = undoDraft(draft); seen.push(starts(draft)) }
  assert.deepEqual(seen, ['11:00', '10:00', '08:00', '09:00'])
  assert.equal(dayText(draft.ranges, 'Wednesday'), '09:00–18:00')
  draft = undoDraft(draft)
  assert.deepEqual(draft.ranges, saved)
  assert.equal(isChanged(draft), false)
  assert.equal(undoDraft(draft), draft, 'an empty history changes nothing')
})

test('typing one time is one undo step, and leaving the field closes it', () => {
  const type = (draft, start) => editDraft(draft, [{ ...draft.ranges[0], start }, ...draft.ranges.slice(1)], 'manual', 'manual-0-start')
  let draft = type(type(startDraft(saved), '01:00'), '10:00')
  assert.equal(draft.steps.length, 1)
  draft = type(closeStep(draft), '11:00')
  assert.equal(draft.steps.length, 2)
  assert.equal(undoDraft(draft).ranges[0].start, '10:00')
  assert.equal(undoDraft(undoDraft(draft)).ranges[0].start, '09:00')
})

test('a drop in the same place adds no undo step', () => {
  const draft = startDraft(saved)
  assert.equal(editDraft(draft, moveRange(saved, 0, 4), 'calendar'), draft)
})

test('creation and deletion undo like any other change, and discard returns to the last save', () => {
  let draft = editDraft(startDraft(saved), [...saved, drawnRange('Friday', 600, 720)], 'calendar')
  draft = editDraft(draft, draft.ranges.slice(1), 'calendar')
  assert.equal(dayText(undoDraft(draft).ranges, 'Monday'), '09:00–12:00, 13:00–17:00')
  assert.equal(dayText(undoDraft(undoDraft(draft)).ranges, 'Friday'), 'No hours')
  assert.deepEqual(discardDraft(draft), startDraft(saved))
})

test('the manual save can name the days that were changed in the calendar', () => {
  let draft = editDraft(startDraft(saved), resizeRange(saved, 0, 'start', 30), 'manual')
  assert.deepEqual(calendarDays(draft), [])
  draft = editDraft(draft, moveRange(draft.ranges, 2, 60, 'Friday'), 'calendar')
  assert.deepEqual(calendarDays(draft), ['Wednesday', 'Friday'])
  assert.deepEqual(changeSummary(draft), [
    { day: 'Monday', before: '09:00–12:00, 13:00–17:00', after: '09:30–12:00, 13:00–17:00', calendar: false },
    { day: 'Wednesday', before: '09:00–17:00', after: 'No hours', calendar: true },
    { day: 'Friday', before: 'No hours', after: '10:00–18:00', calendar: true },
  ])
  assert.deepEqual(calendarDays(undoDraft(draft)), [])
  // Kayıtlı saate geri sürüklenen gün değişmiş sayılmaz.
  const back = editDraft(draft, moveRange(draft.ranges, 2, -60, 'Wednesday'), 'calendar')
  assert.deepEqual(calendarDays(back), [])
})

test('incomplete, uneven, reversed and overlapping times stop a save', () => {
  assert.equal(timeProblem({ start: '09:00', end: '12:00' }), null)
  assert.equal(timeProblem({ start: '', end: '12:00' }).field, 'start')
  assert.match(timeProblem({ start: '09:10', end: '12:00' }).message, /quarter/)
  assert.equal(timeProblem({ start: '12:00', end: '12:00' }).field, 'end')
  assert.equal(draftProblem(saved, {}), '')
  assert.match(draftProblem(saved, { 2: { start: '', end: '17:00' } }), /Wednesday/)
  assert.match(draftProblem([...saved, range('Monday', '11:00', '13:30')], {}), /overlap on Monday/)
  assert.equal(draftProblem([range('Monday', '09:00', '12:00'), range('Monday', '12:00', '13:00')], {}), '', 'touching ranges are allowed')
})

test('moving and resizing snap to quarter hours and stay inside the day', () => {
  assert.deepEqual(moveRange(saved, 2, 22)[2], range('Wednesday', '09:15', '17:15'))
  assert.deepEqual(moveRange(saved, 2, 9999, 'Sunday')[2], range('Sunday', '15:45', '23:45'))
  assert.deepEqual(moveRange(saved, 2, -9999)[2], range('Wednesday', '00:00', '08:00'))
  assert.equal(resizeRange(saved, 2, 'start', 9999)[2].start, '16:45')
  assert.equal(resizeRange(saved, 2, 'end', 9999)[2].end, '23:45')
  assert.deepEqual(drawnRange('Friday', 605, 605), range('Friday', '10:00', '11:00'))
  assert.deepEqual(drawnRange('Friday', 700, 610), range('Friday', '10:00', '11:45'))
})

test('breaks, repeats, weekday copies, merges and free blocks keep the other days', () => {
  assert.equal(dayText(addBreak(saved, 2), 'Wednesday'), '09:00–12:00, 13:00–17:00')
  assert.equal(dayText(toggleRepeat(saved, saved[2], 'Friday'), 'Friday'), '09:00–17:00')
  assert.deepEqual(toggleRepeat(toggleRepeat(saved, saved[2], 'Friday'), saved[2], 'Friday'), saved)
  const copied = copyToWeekdays([...saved, range('Sunday', '08:00', '10:00')], 'Monday')
  assert.equal(dayText(copied, 'Friday'), '09:00–12:00, 13:00–17:00')
  assert.equal(dayText(copied, 'Sunday'), '08:00–10:00')
  const clash = [range('Monday', '09:00', '12:00'), range('Monday', '11:00', '14:00')]
  assert.equal(overlapPairs(clash).length, 1)
  assert.deepEqual(mergeOverlaps(clash), [range('Monday', '09:00', '14:00')])
  assert.deepEqual(freeRange(saved, 'Sunday'), range('Sunday', '09:00', '17:00'))
  assert.deepEqual(freeRange(saved, 'Monday'), range('Monday', '17:00', '18:00'))
  assert.equal(freeRange([range('Monday', '00:00', '23:45')], 'Monday'), null)
  assert.equal(totalMinutes(saved), 15 * 60)
})

const vite = await createServer({ server: { middlewareMode: true, watch: null }, appType: 'custom' })
after(() => vite.close())

test('cards, calendar and totals draw the same hours, and nothing can be saved before a change', async () => {
  const { HoursEditor } = await vite.ssrLoadModule('/src/admin/hours/WeeklyScheduleEditor.tsx')
  let writes = 0
  const noop = () => {}
  const html = renderToStaticMarkup(createElement(HoursEditor, { initial: saved, save: async () => { writes++ }, demo: false,
    onDirtyChange: noop, from: '2026-12-21', to: '2026-12-27', onFromChange: noop, onToChange: noop }))
  assert.equal(html.match(/class="hours-card"/g).length, 7)
  assert.equal(html.match(/aria-controls="hours-day-editor"/g).length, 7)
  assert.equal(html.match(/class="hours-block"/g).length, 3)
  assert.match(html, /aria-label="Monday 13:00–17:00, 4 h"/)
  assert.match(html, /15 h per week/)
  for (const label of ['Save manual changes', 'Save working hours', 'Discard changes', 'Undo'])
    assert.match(html, new RegExp('<button[^>]*disabled=""[^>]*>(?:<svg.*?</svg> )?' + label), label)
  assert.ok(html.indexOf('hours-card') < html.indexOf('hours-grid-editor'), 'the calendar is below the cards')
  assert.equal(writes, 0)
})
