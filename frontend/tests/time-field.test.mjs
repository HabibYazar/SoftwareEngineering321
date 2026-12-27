import assert from 'node:assert/strict'
import { readdir, readFile } from 'node:fs/promises'
import { after, before, test } from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'

let vite, time, fields
before(async () => {
  vite = await createServer({ server: { middlewareMode: true, hmr: false }, appType: 'custom', logLevel: 'error' })
  time = await vite.ssrLoadModule('/src/components/timeOfDay.ts')
  fields = await vite.ssrLoadModule('/src/components/TimeField.tsx')
})
after(() => vite.close())
const render = (Component, props) => renderToStaticMarkup(createElement(Component, { onValueChange() {}, ...props }))

test('typed times are read in 24-hour form and never rounded', () => {
  for (const [text, value] of [['09:30', '09:30'], ['9:30', '09:30'], ['9.30', '09:30'], ['0930', '09:30'], ['23:59', '23:59'], ['09:07', '09:07'], [' 08:15 ', '08:15']]) {
    assert.equal(time.typedTime(text), value, text)
  }
  for (const text of ['', '9', '09:', '09:3', '24:00', '12:60', '9pm', '-1:00']) assert.equal(time.typedTime(text), '', text)
})

test('short entries are completed only when the field is left', () => {
  for (const [text, value] of [['9', '09:00'], ['17', '17:00'], ['930', '09:30'], ['24', ''], ['', ''], ['ab', ''], ['1:3', '']]) {
    assert.equal(time.finishedTime(text), value, text)
  }
})

test('the minute column follows the interval of the screen and keeps a typed minute', () => {
  assert.deepEqual(time.minuteOptions(15), ['00', '15', '30', '45'])
  assert.deepEqual(time.minuteOptions(15, '30'), ['00', '15', '30', '45'])
  assert.deepEqual(time.minuteOptions(15, '07'), ['00', '07', '15', '30', '45'])
  assert.equal(time.minuteOptions(5).length, 12)
  assert.equal(time.hourOptions.length, 24)
  assert.equal(time.hourOptions.at(-1), '23')
})

test('arrow keys step hours and minutes within the day', () => {
  assert.equal(time.stepTime('23:30', 'hour', 1, 15), '00:30')
  assert.equal(time.stepTime('00:30', 'hour', -1, 15), '23:30')
  assert.equal(time.stepTime('09:07', 'minute', 1, 15), '09:15')
  assert.equal(time.stepTime('09:07', 'minute', -1, 15), '09:00')
  assert.equal(time.stepTime('09:45', 'minute', 1, 15), '09:00')
})

test('the time field keeps its label, state and error, and its picker button follows them', () => {
  const plain = render(fields.TimeField, { id: 'start', label: 'Start time', value: '09:00', required: true })
  assert.match(plain, /<label for="start">Start time<\/label>/)
  assert.match(plain, /<input id="start"[^>]*type="text"[^>]*required=""[^>]*value="09:00"/)
  assert.match(plain, /<button type="button"[^>]*popoverTarget="start-picker"[^>]*aria-label="Choose start time"[^>]*aria-haspopup="dialog"[^>]*aria-expanded="false"/i)
  assert.doesNotMatch(plain, /disabled|aria-invalid/)
  assert.match(render(fields.TimeField, { label: 'Start time', value: '', disabled: true }), /<input[^>]*disabled=""[^]*<button[^>]*disabled=""/)
  assert.match(render(fields.TimeField, { label: 'Start time', value: '09:00', readOnly: true }), /<input[^>]*readOnly=""[^]*<button[^>]*disabled=""/i)
  const wrong = render(fields.TimeField, { id: 'end', label: 'End time', value: '09:10', error: 'Use quarter hours, such as 09:15.' })
  assert.match(wrong, /aria-invalid="true" aria-describedby="end-error"/)
  assert.match(wrong, /id="end-error" class="field-error">Use quarter hours/)
})

test('a date and time keep one value in two labelled fields', () => {
  const html = render(fields.DateTimeField, { label: 'Start', value: '2026-12-23T08:15', today: '2026-12-23' })
  assert.match(html, /role="group" aria-label="Start"/)
  assert.match(html, />Start date<[^]*type="text"[^>]*value="23\/12\/2026"/)
  assert.match(html, />Start time<[^]*value="08:15"/)
})

test('no screen opens the native time list of the browser', async () => {
  const source = new URL('../src/', import.meta.url)
  for (const name of await readdir(source, { recursive: true })) {
    if (!name.endsWith('.tsx')) continue
    assert.doesNotMatch(await readFile(new URL(name.replaceAll('\\', '/'), source), 'utf8'), /type="(?:time|datetime-local)"/, name)
  }
})
