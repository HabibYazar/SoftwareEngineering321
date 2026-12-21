import { useSyncExternalStore } from 'react'
import { translations } from './translations'

const key = 'hms.language'
const listeners = new Set<() => void>()
function initialLanguage() {
  try { return localStorage.getItem(key) === 'tr' ? 'tr' : 'en' }
  catch { return 'en' }
}
export let language = initialLanguage()
if (typeof document !== 'undefined') document.documentElement.lang = language
function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}
const snapshot = () => language
export function useLanguage() {
  return useSyncExternalStore(subscribe,snapshot,snapshot)
}
export function toggleLanguage() {
  language = language === 'en' ? 'tr' : 'en'
  document.documentElement.lang = language
  try { localStorage.setItem(key,language) } catch { /* Session only */ }
  listeners.forEach(listener => listener())
}

export function t<T>(value:T): T extends string ? string : T
export function t(value:unknown) {
  if (typeof value !== 'string') return value
  const text = value.trim()
  if (language === 'tr' && text.startsWith('My appointments · ')) return translations['My appointments ·'] + text.slice('My appointments ·'.length)
  if (language === 'tr' && Object.hasOwn(translations,text)) return translations[text]
  return value
}

export const dateLocale = () => language === 'tr' ? 'tr-TR' : 'en-GB'
