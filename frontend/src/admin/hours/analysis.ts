import type { DoctorActivity } from '../../analytics/model.ts'
import { adjacentCalendarDate, calendarDay } from '../../components/dateOnly.ts'

/** Verilen günün haftasının pazartesisi. */
export function weekStart(date: string) {
  const day = calendarDay(date)!.getUTCDay()
  return adjacentCalendarDate(date, -((day + 6) % 7))!
}

/** Kısa aralıkta günler, uzun aralıkta pazartesi başlayan haftalar gösterilir. */
export function trend(dates: string[], minutes: number[], dailyLimit = 31) {
  if (dates.length <= dailyLimit) return { unit: 'day' as const, dates, minutes }
  const weeks = new Map<string, number>()
  dates.forEach((date, index) => { const week = weekStart(date); weeks.set(week, (weeks.get(week) ?? 0) + minutes[index]) })
  return { unit: 'week' as const, dates: [...weeks.keys()], minutes: [...weeks.values()] }
}

export const average = (values: number[]) => values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0
export const toHours = (minutes: number) => Math.round(minutes / 6) / 10

/** Karşılaştırma ortalaması hekimin kendisini de içerir; vardiyası olmayan hekim sıfır saat sayılır. */
export function weeklyComparison(doctor: DoctorActivity, doctors: DoctorActivity[]) {
  const peers = doctors.filter(item => item.departmentId === doctor.departmentId)
  return { doctor: doctor.weeklyAverageMinutes, department: average(peers.map(item => item.weeklyAverageMinutes)),
    hospital: average(doctors.map(item => item.weeklyAverageMinutes)), peers: peers.length }
}

/** Ayın ilk gününden başlayarak ardışık ay başlangıçları; son öğe aralığın bitişidir. */
export function monthStarts(today: string, before: number, after: number) {
  const [year, month] = today.split('-').map(Number)
  return Array.from({ length: before + after + 2 }, (_, index) =>
    new Date(Date.UTC(year, month - 1 - before + index, 1)).toISOString().slice(0, 10))
}
