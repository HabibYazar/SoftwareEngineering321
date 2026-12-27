import { useSyncExternalStore } from 'react'
import { tr } from './tr.ts'

export type Language = 'en' | 'tr'
const languageKey = 'hms.language'
const listeners = new Set<() => void>()

function savedLanguage(): Language {
  try { return localStorage.getItem(languageKey) === 'tr' ? 'tr' : 'en' }
  catch { return 'en' }
}

let current = savedLanguage()
let switched = false
if (typeof document !== 'undefined') document.documentElement.lang = current

export const language = () => current

export function setLanguage(next: Language) {
  switched ||= next !== current
  current = next
  if (typeof document !== 'undefined') document.documentElement.lang = next
  try { localStorage.setItem(languageKey, next) } catch { /* Yalnızca bu oturum için geçerli olur. */ }
  listeners.forEach(listener => listener())
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

/** Dil değişince bileşeni yeniden çizer. App kökte kullanır; açık formlar ve seçimler korunur. */
export const useLanguage = () => useSyncExternalStore(subscribe, language, language)

/**
 * İngilizce metin sözlüğün anahtarıdır: t('{0} of {1}', 3, 10). Sözlükte olmayan metin olduğu gibi döner;
 * hasta adı, not ve sunucu kaydı bu işlevden geçirilmez.
 */
export function t(text: string, ...values: unknown[]): string
export function t(text: string | undefined, ...values: unknown[]): string | undefined
export function t(text: string | undefined, ...values: unknown[]) {
  if (text === undefined) return text
  const found = current === 'tr' && Object.hasOwn(tr, text) ? tr[text] : text.replace(/\|\w+$/, '')
  return values.length ? found.replace(/\{(\d)\}/g, (_, index) => String(values[Number(index)] ?? '')) : found
}

const shown = (key: string) => key.replace(/\|\w+$/, '')
const pattern = (text: string) => new RegExp('^' + text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\\\{(\d)\\\}/g, '(?<v$1>.*?)') + '$', 's')
let index: Record<Language, { exact: Map<string, string>; forms: { form: RegExp; key: string; size: number }[] }> | undefined

// Metnin yazıldığı dildeki biçiminden sözlük anahtarına dönüş.
function readBack() {
  if (index) return index
  index = { en: { exact: new Map(), forms: [] }, tr: { exact: new Map(), forms: [] } }
  for (const [key, turkish] of Object.entries(tr)) for (const [name, text] of [['en', shown(key)], ['tr', turkish]] as const) {
    const size = text.replace(/\{\d\}|\P{L}/gu, '').length
    if (!/\{\d\}/.test(text)) { if (!index[name].exact.has(text)) index[name].exact.set(text, key) }
    else if (size > 2) index[name].forms.push({ form: pattern(text), key, size })
  }
  for (const { forms } of Object.values(index)) forms.sort((a, b) => b.size - a.size)
  return index
}

// Cümle içindeki ad küçük harfle yazılmış olabilir: "Could not refresh physician shifts."
function inner(text: string | undefined) {
  const shownText = live(text)
  if (!text || shownText !== text) return shownText
  const capital = text.slice(0, 1).toLocaleUpperCase(current === 'tr' ? 'en-GB' : 'tr-TR') + text.slice(1)
  const other = live(capital)
  return other === capital ? text : lower(other)
}

/** Durumda saklanan ileti (doğrulama hatası, bildirim) yazıldıktan sonra dil değiştiyse onu seçili dilde gösterir. */
export function live(text: string): string
export function live(text: string | undefined): string | undefined
export function live(text: string | undefined) {
  if (!text || !switched) return t(text)
  const { exact, forms } = readBack()[current === 'tr' ? 'en' : 'tr']
  const known = exact.get(text)
  if (known) return t(known)
  for (const { form, key } of forms) {
    const values = form.exec(text)?.groups
    if (values) return t(key, ...Array.from({ length: 10 }, (_, place) => inner(values['v' + place])))
  }
  return text
}

/** Cümle içinde kullanılacak küçük harfli biçim. */
export const lower = (text: string) => text.toLocaleLowerCase(current === 'tr' ? 'tr-TR' : 'en-GB')
/** Aramada büyük/küçük harf ayrımını kaldırır. İ, I, ı ve i iki dilde de aynı sayılır. */
export const fold = (text: string) => text.normalize('NFC').toLocaleLowerCase('tr-TR').replaceAll('ı', 'i')
export const locale = () => current === 'tr' ? 'tr-TR' : 'en-GB'

/** SUNUCU_KODU → "Sunucu kodu": sözlükte aranacak okunur biçim. */
export function words(code: string) {
  const text = code.replaceAll('_', ' ').toLowerCase()
  return text.slice(0, 1).toUpperCase() + text.slice(1)
}
