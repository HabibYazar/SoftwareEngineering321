import assert from 'node:assert/strict'
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { after, afterEach } from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import ts from 'typescript'
import { createServer } from 'vite'
import { tr } from '../src/i18n/tr.ts'

const store = new Map()
globalThis.localStorage = { getItem: key => store.get(key) ?? null, setItem: (key, value) => store.set(key, String(value)) }
// Kendi önbelleği: aynı anda çalışan öteki test dosyalarıyla Vite önbelleğini paylaşmaz.
const cacheDir = mkdtempSync(join(tmpdir(), 'hms-localization-'))
const vite = await createServer({ server: { middlewareMode: true, watch: null }, appType: 'custom', cacheDir })
after(async () => { await vite.close(); rmSync(cacheDir, { recursive: true, force: true }) })
const load = path => vite.ssrLoadModule('/src/' + path)
const { live, setLanguage, t } = await load('i18n/language.ts')
afterEach(() => setLanguage('en'))

const noop = () => {}
const render = (Component, props) => renderToStaticMarkup(createElement(Component, props))
const inBoth = make => { setLanguage('en'); const en = make(); setLanguage('tr'); return { en, tr: make() } }
const range = (day, start, end) => ({ day, start, end })
const saved = [range('Monday', '09:00', '12:00'), range('Monday', '13:00', '17:00'), range('Wednesday', '09:00', '17:00')]

test('every sentence in the interface code has a Turkish text', () => {
  const root = new URL('../src/', import.meta.url)
  // Ekrana çıkmayan geliştirici iletileri ve örnek PDF içeriği.
  const internal = new Set(['AuthProvider is required', 'Synthetic HMS Community demonstration report'])
  const missing = []
  for (const name of readdirSync(root, { recursive: true }).map(item => item.replaceAll('\\', '/')).filter(item => /\.tsx?$/.test(item) && !item.startsWith('i18n/'))) {
    const tree = ts.createSourceFile(name, readFileSync(new URL(name, root), 'utf8'), ts.ScriptTarget.Latest, true, name.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS)
    const walk = node => {
      const text = ts.isStringLiteralLike(node) || ts.isJsxText(node) ? node.text.trim() : ''
      if (/^[A-Z][a-z]* .*[a-z].*[.?…]$/.test(text) && !internal.has(text) && !Object.hasOwn(tr, text)) missing.push(name + ': ' + text)
      if (ts.isJsxText(node) && /\p{L}{2}/u.test(text) && !Object.hasOwn(tr, text) && text !== 'HMS Community' && !/^ser$/i.test(text)) missing.push(name + ': ' + text)
      ts.forEachChild(node, walk)
    }
    walk(tree)
  }
  assert.deepEqual(missing, [])
})

test('route names and role names have a Turkish text', async () => {
  const { roleLabels, workflowRoutes } = await load('auth/routing.ts')
  for (const route of workflowRoutes) assert.ok(Object.hasOwn(tr, route.label), route.label)
  for (const label of Object.values(roleLabels)) assert.ok(Object.hasOwn(tr, label), label)
  assert.equal(Object.keys(roleLabels).length, 8)
})

test('Turkish texts use Turkish letters, never broken encoding', () => {
  for (const [key, value] of Object.entries(tr)) {
    assert.doesNotMatch(value, /[ÃÄÅ�]/, key)
    assert.equal(value, value.normalize('NFC'), key)
  }
  setLanguage('tr')
  assert.equal(t('Wednesday'), 'Çarşamba')
  assert.equal(t('Friday'), 'Cuma')
})

test('a message kept from before the switch follows the language, and unknown text stays', () => {
  const english = t('Use {0} characters or fewer.', 100)
  assert.equal(live(english), english)
  setLanguage('tr')
  const turkish = t('Use {0} characters or fewer.', 100)
  assert.notEqual(turkish, english)
  assert.equal(live(english), turkish)
  assert.equal(live(t('This field is required.')), t('This field is required.'))
  assert.equal(live('Ayşe YILMAZ'), 'Ayşe YILMAZ')
  assert.equal(live(undefined), undefined)
  setLanguage('en')
  assert.equal(live(turkish), english)
})

test('field errors and warnings are drawn in the selected language after a switch', async () => {
  const { Alert, TextField } = await load('components/ui.tsx')
  const error = t('This field is required.')
  setLanguage('tr')
  assert.match(render(TextField, { label: 'x', error }), new RegExp('field-error">' + tr['This field is required.']))
  assert.match(render(Alert, { children: 'Appointment not found.' }), /Randevu bulunamadı\./)
})

test('validation messages change, validated payloads and enum values do not', async () => {
  const { validateRegistration, emptyRegistration } = await load('patients/validation.ts')
  const empty = inBoth(() => validateRegistration(emptyRegistration, false).errors)
  assert.deepEqual(Object.keys(empty.tr), Object.keys(empty.en))
  for (const field of Object.keys(empty.en)) assert.notEqual(empty.tr[field], empty.en[field], field)
  const draft = { ...emptyRegistration, nationalId: '10000000146', firstName: 'Işıl', lastName: 'Çağ', dateOfBirth: '1990-02-03', gender: 'Female',
    phone: '0532 123 45 67', address: 'Sentetik adres', conditionLevel: 'STABLE' }
  const { conditionLevels } = await load('patients/types.ts')
  draft.conditionLevel = conditionLevels[0]
  const valid = inBoth(() => validateRegistration(draft, false))
  assert.ok(valid.en.payload)
  assert.deepEqual(valid.tr, valid.en)
  assert.equal(valid.tr.payload.gender, 'Female')
})

test('server failures are explained in the selected language without raw text', async () => {
  const { httpJson, workflowMessage } = await load('sprintWorkflows/http.ts')
  const read = status => httpJson(async () => new Response(JSON.stringify({ code: 'X', detail: 'INTERNAL' }), { status, headers: { 'Content-Type': 'application/problem+json' } }), '/x').catch(workflowMessage)
  for (const status of [401, 403, 404, 409, 503]) {
    setLanguage('en'); const en = await read(status)
    setLanguage('tr'); const turkish = await read(status)
    assert.notEqual(turkish, en, String(status))
    assert.doesNotMatch(en + turkish, /INTERNAL/)
  }
})

test('a missing permission is named in both languages without the server code', async () => {
  const { MissingPermission } = await load('components/MissingPermission.tsx')
  const view = inBoth(() => render(MissingPermission, { permissions: ['manageRolePermissions'] }))
  assert.match(view.en, /“Edit the role-permission matrix”/)
  assert.match(view.tr, /“Rol–izin matrisini düzenleme”/)
  assert.doesNotMatch(view.en + view.tr, /[A-Z]+(?:_[A-Z]+)+/)
  assert.doesNotMatch(view.tr, /Ask an administrator/)
})

test('the weekly editor keeps hours and raw days, and draws both languages', async () => {
  const { HoursEditor } = await load('admin/hours/WeeklyScheduleEditor.tsx')
  let writes = 0
  const view = inBoth(() => render(HoursEditor, { initial: saved, save: async () => { writes++ }, demo: false, onDirtyChange: noop, from: '2026-12-21', to: '2026-12-27', onFromChange: noop, onToChange: noop }))
  assert.match(view.en, /aria-label="Monday 13:00–17:00, 4 h"/)
  assert.match(view.tr, /aria-label="Pazartesi 13:00–17:00, 4 sa"/)
  for (const pattern of [/class="hours-card"/g, /class="hours-block"/g, /<button/g, /disabled=""/g, /<svg/g]) assert.equal(view.tr.match(pattern).length, view.en.match(pattern).length, String(pattern))
  assert.doesNotMatch(view.tr.replace(/value="[^"]*"/g, ''), /\b(Monday|Tuesday|Save|Undo|Discard|Mon|Copy|Break)\b/)
  assert.equal(writes, 0)
})

test('drafts, changed days and save problems do not depend on the language', async () => {
  const { changeSummary, dayText, draftProblem, editDraft, startDraft, undoDraft } = await load('admin/hours/hoursDraft.ts')
  const next = saved.map((item, index) => index === 2 ? range('Wednesday', '10:00', '17:00') : item)
  const steps = inBoth(() => { const draft = editDraft(startDraft(saved), next, 'calendar'); return { draft, days: changeSummary(draft).map(item => item.day), undone: undoDraft(draft).ranges } })
  assert.deepEqual(steps.tr, steps.en)
  assert.deepEqual(steps.tr.days, ['Wednesday'])
  assert.equal(dayText([], 'Sunday'), tr['No hours'])
  const overlap = inBoth(() => draftProblem([range('Monday', '09:00', '12:00'), range('Monday', '11:00', '13:00')], {}))
  assert.match(overlap.en, /Monday/)
  assert.match(overlap.tr, /Pazartesi/)
})

test('the time picker keeps 24-hour values and names its parts in Turkish', async () => {
  const { TimeField } = await load('components/TimeField.tsx')
  const { TimeFields } = await load('admin/hours/TimeFields.tsx')
  const view = inBoth(() => render(TimeField, { id: 'start', label: t('Start time'), value: '23:45', onValueChange: noop }))
  for (const html of [view.en, view.tr]) assert.match(html, /value="23:45"/)
  assert.match(view.en, /aria-label="Choose start time"/)
  assert.doesNotMatch(view.tr, /Choose|Start time/)
  const wrong = inBoth(() => render(TimeFields, { value: { start: '09:00', end: '10:00' }, pending: { start: '09:10', end: '10:00' }, onChange: noop, onDone: noop }))
  assert.match(wrong.en, /Use quarter hours, such as 09:15\./)
  assert.match(wrong.tr, new RegExp(tr['Use quarter hours, such as 09:15.'].replace(/[.*+?()]/g, '\\$&')))
})

test('the shift week shows an overnight shift at the same hours with Turkish day and month names', async () => {
  const { WeekTimeline } = await load('admin/shifts/WeekTimeline.tsx')
  const rows = [{ id: 'one', clinicianId: 'a', name: 'Dr. Ada', type: 'NIGHT', startsAt: '2026-12-31T17:00:00Z', endsAt: '2027-01-01T05:00:00Z' }]
  const view = inBoth(() => render(WeekTimeline, { rows, monday: '2026-12-28', today: '2026-12-31', departments: new Map([['a', 'Cardiology']]), blocked: false, onEdit: noop }))
  assert.match(view.en, /Dr\. Ada, Night, 31 Dec 2026, 20:00 – 1 Jan 2027, 08:00 \(12 h\)/)
  assert.match(view.tr, /Dr\. Ada, Gece, 31 Ara 2026, 20:00 – 1 Oca 2027, 08:00 \(12 sa\)/)
  assert.doesNotMatch(view.tr, /Night/)
  assert.match(view.tr, /Pzt/)
  assert.match(view.tr, /Cardiology/, 'department names are stored data')
  assert.deepEqual(view.tr.match(/left:[^;"]*|width:[^;"]*/g), view.en.match(/left:[^;"]*|width:[^;"]*/g))
})

test('the calendar starts on Monday and names days and months in the selected language', async () => {
  const { DateCalendar } = await load('components/DateCalendar.tsx')
  const view = inBoth(() => render(DateCalendar, { value: '2026-12-31', today: '2026-12-23', select: noop }))
  assert.match(view.en, /Thursday,? 31 December 2026/)
  assert.match(view.tr, /31 Aralık 2026 Perşembe/)
  assert.doesNotMatch(view.tr, /December|Thursday|Today|Previous Month/)
  const days = html => html.match(/data-day="[^"]*"/g)
  assert.deepEqual(days(view.tr), days(view.en))
})

test('numbers, percentages and dates use the locale; the stored value does not change', async () => {
  const { formatNumber, formatPercent } = await load('components/charts/Charts.tsx')
  const { formatDateTime, formatDuration, hospitalInstant } = await load('components/time.ts')
  const view = inBoth(() => [formatNumber(1234.5), formatPercent(12.5), formatDateTime('2026-12-31T21:00:00Z'), formatDuration(90)])
  assert.deepEqual(view.en.slice(0, 3), ['1,234.5', '12.5%', '1 Jan 2027, 00:00'])
  assert.deepEqual(view.tr.slice(0, 3), ['1.234,5', '%12,5', '1 Oca 2027, 00:00'])
  assert.notEqual(view.tr[3], view.en[3])
  if (hospitalInstant) { const instant = inBoth(() => hospitalInstant('2027-01-01T00:00')); assert.equal(instant.tr, instant.en) }
})

test('country names follow the language while the stored code and search stay', async () => {
  const { countryName, filterPhoneCountries, phoneCountryOption } = await load('patients/phoneCountryOptions.ts')
  const names = inBoth(() => countryName(phoneCountryOption('DE')))
  assert.deepEqual(names, { en: 'Germany', tr: 'Almanya' })
  assert.equal(filterPhoneCountries('Germany')[0].code, 'DE')
  assert.equal(filterPhoneCountries('almanya')[0].code, 'DE')
})

test('every page heading, the navigation button names and the language button exist in both languages', async () => {
  const { PageHeading } = await load('components/PageHeading.tsx')
  const { workflowRoutes } = await load('auth/routing.ts')
  for (const { path, label } of workflowRoutes) {
    const view = inBoth(() => render(PageHeading, { path }))
    assert.ok(view.tr.includes(tr[label].replaceAll('&', '&amp;')), path)
    assert.equal(view.tr.match(/<svg/g)?.length, view.en.match(/<svg/g)?.length, path)
    assert.notEqual(view.tr, view.en, path)
  }
  const { LanguageToggle } = await load('i18n/LanguageToggle.tsx')
  const button = inBoth(() => render(LanguageToggle, {}))
  assert.match(button.en, /lang="tr"[^>]*aria-label="Türkçeye geç \(TR\)"/)
  assert.match(button.tr, /lang="en"[^>]*aria-label="Switch to English \(EN\)"/)
})

test('a kept message with a lower-case name inside is translated as a whole', () => {
  const english = t('Could not refresh {0}. {1}', 'physician shifts', t('This field is required.'))
  setLanguage('tr')
  const shown = live(english)
  assert.doesNotMatch(shown, /physician|refresh|required/)
  assert.match(shown, /nöbetleri/)
})
