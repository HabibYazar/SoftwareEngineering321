export type DateBounds = { min?: string; max?: string }

export function isDateOnly(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000')) return false
  return calendarDateValue(toCalendarDay(value)) === value
}

// Takvim günü saat diliminden bağımsız kalır. Date yalnızca takvim bileşenine aktarılır.
function toCalendarDay(value: string) {
  const [year, month, day] = value.split('-').map(Number)
  const date = new Date(0)
  date.setUTCHours(12, 0, 0, 0)
  date.setUTCFullYear(year, month - 1, day)
  return date
}

function formatParts(year: number, month: number, day: number) {
  return String(year).padStart(4, '0') + '-' + String(month).padStart(2, '0') + '-' + String(day).padStart(2, '0')
}

export function calendarDateValue(date: Date) {
  return formatParts(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate())
}

export function localDateValue(date = new Date()) {
  return formatParts(date.getFullYear(), date.getMonth() + 1, date.getDate())
}

// Türkiye'de tarihler GG.AA.YYYY biçiminde gösterilir. API ve form değerleri YYYY-AA-GG olarak kalır.
export function formatDateOnly(value: string) {
  if (typeof document !== 'undefined' && document.documentElement.lang === 'en' && isDateOnly(value))
    return new Intl.DateTimeFormat('en-GB',{timeZone:'UTC',dateStyle:'medium'}).format(new Date(value+'T12:00:00Z'))
  return isDateOnly(value) ? value.slice(8, 10) + '.' + value.slice(5, 7) + '.' + value.slice(0, 4) : value
}

export function calendarDay(value: string | undefined) {
  return isDateOnly(value) ? toCalendarDay(value) : undefined
}

export function adjacentCalendarDate(value: string, days: number) {
  const date = calendarDay(value)
  if (!date) return
  date.setUTCDate(date.getUTCDate() + days)
  const next = calendarDateValue(date)
  return isDateOnly(next) ? next : undefined
}

export function isWithinDateBounds(value: string, { min, max }: DateBounds) {
  return isDateOnly(value) && (!min || value >= min) && (!max || value <= max)
}

export function selectedDateValue(date: Date | undefined, bounds: DateBounds) {
  if (!date) return
  const value = calendarDateValue(date)
  return isWithinDateBounds(value, bounds) ? value : undefined
}

export function calendarView(value: string, today: string, { min, max }: DateBounds) {
  const lower = calendarDay(min)
  const upper = calendarDay(max)
  const requested = calendarDay(value)
  const selected = isWithinDateBounds(value, { min, max }) ? requested : undefined
  const current = toCalendarDay(today)
  let month = requested ?? current
  if (lower && month < lower) month = lower
  if (upper && month > upper) month = upper
  const year = month.getUTCFullYear()
  const firstYear = String(Math.max(1, year - 100)).padStart(4, '0')
  const lastYear = String(Math.min(9999, year + 100)).padStart(4, '0')
  return {
    selected, today: current, month,
    startMonth: lower ?? toCalendarDay(firstYear + '-01-01'),
    endMonth: upper ?? toCalendarDay(lastYear + '-12-31'),
    disabled: { before: lower, after: upper },
  }
}
