import { fold, language } from '../i18n/language.ts'
import { tr } from '../i18n/tr.ts'
import { isDateOnly } from './dateOnly.ts'

export interface DateParts { day: string; month: string; year: string }
export const emptyParts: DateParts = { day: '', month: '', year: '' }
export const monthNames = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

export function splitDate(value: string): DateParts {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  return match ? { day: String(Number(match[3])), month: String(Number(match[2])), year: match[1] } : emptyParts
}

/** Üç parça da girildiyse YYYY-AA-GG; eksikse boş. 30 Şubat gibi günler kaydırılmaz, doğrulama hatası üretir. */
export function joinDate({ day, month, year }: DateParts) {
  return day && month && year.length === 4 ? year + '-' + month.padStart(2, '0') + '-' + day.padStart(2, '0') : ''
}

/** Gün ayda yoksa (30 Şubat, artık yıl olmayan 29 Şubat) o ayın son günü; geçerliyse undefined. */
export function lastDayIfInvalid({ day, month, year }: DateParts) {
  if (!day || !month) return
  // Yıl henüz yazılmadıysa 29 Şubat kabul edilir.
  const last = new Date(Date.UTC(year.length === 4 ? Number(year) : 2000, Number(month), 0)).getUTCDate()
  return Number(day) < 1 || Number(day) > last ? last : undefined
}

/** Yapıştırılan tam tarih: 21.12.1980, 21/12/1980, 21-12-1980, 1980-12-21, 21 Dec 1980 veya 21 Aralık 1980. */
export function parseDateText(text: string): string | undefined {
  const value = text.normalize('NFC').trim()
  const iso = /^(\d{4})[-./](\d{1,2})[-./](\d{1,2})$/.exec(value)
  const local = /^(\d{1,2})[-./\s](\d{1,2})[-./\s](\d{4})$/.exec(value)
  const named = /^(\d{1,2})[\s-](\p{L}{3,9})[\s-](\d{4})$/u.exec(value)
  const month = named ? monthNames.findIndex(name => [name, tr[name]].some(label => fold(label).startsWith(fold(named[2])))) + 1 : 0
  const joined = iso ? joinDate({ year: iso[1], month: iso[2], day: iso[3] })
    : local ? joinDate({ day: local[1], month: local[2], year: local[3] })
    : named && month ? joinDate({ day: named[1], month: String(month), year: named[3] }) : ''
  return isDateOnly(joined) ? joined : undefined
}

/** Tarih kutusundaki biçim, seçili dile göre: 21.12.2026 veya 21/12/2026. Değerin kendisi YYYY-AA-GG kalır. */
export function dateText(value: string) {
  return isDateOnly(value) ? value.split('-').reverse().join(language() === 'tr' ? '.' : '/') : ''
}

/** Tarih kutusuna yazılan metin. Ayraçsız 21122026 da kabul edilir; eksik veya olmayan bir gün boş değerdir. */
export function typedDate(text: string) {
  return parseDateText(text.trim().replace(/^(\d{2})(\d{2})(\d{4})$/, '$1.$2.$3')) ?? ''
}
