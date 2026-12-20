import { adjacentCalendarDate, calendarDay } from '../../components/dateOnly.ts'
import { workingDays, type WorkingHours } from '../../sprintWorkflows/model.ts'

export function previewWeeklyHours(ranges: WorkingHours[], from: string, to: string) {
  const start = calendarDay(from)
  const end = calendarDay(to)
  if (!start || !end || from > to) return null
  const length = Math.round((end.getTime() - start.getTime()) / 86_400_000) + 1
  if (length > 42) return null
  return Array.from({ length }, (_, index) => {
    const day = workingDays[(start.getUTCDay() + index + 6) % 7]
    return { date: adjacentCalendarDate(from, index)!, day, ranges: ranges.filter(range => range.day === day) }
  })
}
