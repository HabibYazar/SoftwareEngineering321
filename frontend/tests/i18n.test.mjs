import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import test from 'node:test'
import ts from 'typescript'
import { tr } from '../src/i18n/tr.ts'

const store = new Map()
globalThis.localStorage = { getItem: key => store.get(key) ?? null, setItem: (key, value) => store.set(key, String(value)) }
const { language, locale, lower, setLanguage, t, words } = await import('../src/i18n/language.ts')
const time = await import('../src/components/time.ts')

const source = new URL('../src/', import.meta.url)
const files = readdirSync(source, { recursive: true }).map(name => name.replaceAll('\\', '/'))
  .filter(name => /\.tsx?$/.test(name) && !name.startsWith('i18n/'))

/** Koddaki her t(…) çağrısını gezer. */
function eachCall(visit) {
  for (const name of files) {
    const tree = ts.createSourceFile(name, readFileSync(new URL(name, source), 'utf8'), ts.ScriptTarget.Latest, true, name.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS)
    const walk = (node, inside) => {
      if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 't') visit(name, node, inside)
      ts.forEachChild(node, child => walk(child, inside || ts.isFunctionLike(node)))
    }
    walk(tree, false)
  }
}
const places = text => [...new Set(text.match(/\{\d\}/g) ?? [])].sort().join()

test('every translated literal in the code has a Turkish text', () => {
  const missing = new Set()
  let count = 0
  eachCall((name, node) => {
    const [text] = node.arguments
    if (text && ts.isStringLiteralLike(text)) { count++; if (!Object.hasOwn(tr, text.text)) missing.add(name + ': ' + text.text) }
  })
  assert.ok(count > 1000)
  assert.deepEqual([...missing], [])
})

test('no text is translated once at module load', () => {
  const early = []
  eachCall((name, node, inside) => { if (!inside) early.push(name + ': ' + node.getText()) })
  assert.deepEqual(early, [])
})

test('placeholders match in both languages and no translation is empty', () => {
  for (const [english, turkish] of Object.entries(tr)) {
    assert.ok(turkish.trim(), english)
    assert.equal(places(turkish), places(english), english)
  }
})

test('fixed labels shown from lists are in the dictionary', async () => {
  const lists = []
  for (const path of ['analytics/model.ts', 'facility/model.ts', 'admissions/model.ts', 'appointments/model.ts', 'auth/roles.ts', 'admin/shifts/model.ts', 'admin/audit/auditModel.ts', 'pages/workflowRoutes.ts', 'wards/model.ts'])
    if (files.includes(path)) lists.push([path, await import(new URL(path, source))])
  const found = []
  const collect = (value, key) => {
    if (typeof value === 'string') { if (/label|title/i.test(key)) found.push(value) }
    else if (Array.isArray(value)) value.forEach(item => collect(item, key))
    else if (value && typeof value === 'object') Object.entries(value).forEach(([name, item]) => collect(item, /labels?$/i.test(key) ? key : name))
  }
  for (const [, module] of lists) for (const [name, value] of Object.entries(module)) collect(value, name)
  assert.ok(found.length > 40)
  assert.deepEqual([...new Set(found)].filter(text => !Object.hasOwn(tr, text)), [])
})

test('English is the default; the choice is stored and switches back', () => {
  assert.equal(language(), 'en')
  assert.equal(t('Cancel'), 'Cancel')
  setLanguage('tr')
  assert.equal(store.get('hms.language'), 'tr')
  assert.equal(t('{0} of {1}', 3, 10), '3 / 10')
  assert.equal(locale(), 'tr-TR')
  assert.equal(lower('İPTAL Işık'), 'iptal ışık')
  setLanguage('en')
  assert.equal(t('{0} of {1}', 3, 10), '3 of 10')
  assert.equal(locale(), 'en-GB')
})

test('unknown text and user data stay as they are; a value is never read as a placeholder', () => {
  setLanguage('tr')
  assert.equal(t('Ayşe YILMAZ'), 'Ayşe YILMAZ')
  assert.equal(t('constructor'), 'constructor')
  assert.equal(t('Bed {0}', '{1}'), 'Yatak {1}')
  setLanguage('en')
  assert.equal(t('Day|calendar'), 'Day')
  assert.equal(words('RECORD_VIEW'), 'Record view')
})

test('dates follow the language and stay in Istanbul time', () => {
  const instant = '2026-08-31T21:30:00Z'
  assert.match(time.formatDateTime(instant), /1 Sep 2026.*00:30/)
  setLanguage('tr')
  assert.match(time.formatDateTime(instant), /1 Eyl 2026.*00:30/)
  setLanguage('en')
})
