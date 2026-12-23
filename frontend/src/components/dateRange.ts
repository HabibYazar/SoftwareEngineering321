import { t } from '../i18n/language.ts'
import { adjacentCalendarDate } from './dateOnly.ts'

export interface DateRange { from: string; to: string }
export const rangePresets = [7, 14, 30, 90] as const
/** Sunucunun kabul ettiği en uzun aralık. */
export const maxRangeDays = 366

export function lastDays(today: string, days: number): DateRange {
  return { from: adjacentCalendarDate(today, 1 - days)!, to: today }
}

export function rangeDays({ from, to }: DateRange) {
  return Math.round((Date.parse(to + 'T00:00:00Z') - Date.parse(from + 'T00:00:00Z')) / 86_400_000) + 1
}

export function rangeError(range: DateRange) {
  if (!range.from || !range.to) return t('Choose a start and an end date.')
  const days = rangeDays(range)
  return days < 1 ? t('The end date must not be before the start date.') : days > maxRangeDays ? t('Choose a range of up to one year.') : ''
}
