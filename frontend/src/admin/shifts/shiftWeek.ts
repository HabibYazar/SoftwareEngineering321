import { adjacentCalendarDate } from '../../components/dateOnly.ts'
import { formatShortDay, formatTime } from '../../components/time.ts'
import { hospitalInstant, hospitalLocalTime, type Shift } from './model.ts'

/** Verilen günün içinde bulunduğu haftanın pazartesisi. */
export function weekStart(date: string) {
  const weekday = (new Date(date + 'T12:00:00Z').getUTCDay() + 6) % 7
  return adjacentCalendarDate(date, -weekday) ?? date
}

export const weekDates = (monday: string) => Array.from({ length: 7 }, (_, index) => adjacentCalendarDate(monday, index) ?? monday)

export interface TimelinePart<T extends Shift> {
  shift: T; offset: number; size: number; startsBefore: boolean; endsAfter: boolean
}

/** Haftayla kesişen vardiyalar, haftanın yüzdesi olarak. Kayıt bölünmez; yalnızca çizimi hafta sınırında kesilir. */
export function timelineParts<T extends Shift>(shifts: T[], monday: string): TimelinePart<T>[] {
  const start = Date.parse(hospitalInstant(monday + 'T00:00')!)
  const end = Date.parse(hospitalInstant((adjacentCalendarDate(monday, 7) ?? monday) + 'T00:00')!)
  return shifts.map(shift => ({ shift, from: Date.parse(shift.startsAt), to: Date.parse(shift.endsAt) }))
    .filter(({ from, to }) => to > start && from < end).sort((a, b) => a.from - b.from)
    .map(({ shift, from, to }) => ({
      shift, offset: 100 * (Math.max(start, from) - start) / (end - start),
      size: 100 * (Math.min(end, to) - Math.max(start, from)) / (end - start),
      startsBefore: from < start, endsAfter: to > end,
    }))
}

/** Haftadan taşan uçta gün de yazılır: "18 Dec 20:00–08:00". */
export const partTimes = ({ shift, startsBefore, endsAfter }: TimelinePart<Shift>) => {
  const day = (value: string) => formatShortDay(hospitalLocalTime(value)) + ' '
  return (startsBefore ? day(shift.startsAt) : '') + formatTime(shift.startsAt) + '–' + (endsAfter ? day(shift.endsAt) : '') + formatTime(shift.endsAt)
}
