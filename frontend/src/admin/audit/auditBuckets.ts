import { formatShortDay, formatTime } from '../../components/time.ts'
import { hospitalLocalTime } from '../shifts/model.ts'
import type { ActivityEvent } from './activityReader.ts'
import { auditResults } from './auditModel.ts'

const HOUR = 3_600_000
export const resultKeys = ['SUCCESS', 'FAILURE', 'DENIED', 'OTHER'] as const
export type ResultKey = typeof resultKeys[number]
export const resultKey = (value: string): ResultKey => Object.hasOwn(auditResults, value) ? value as ResultKey : 'OTHER'

export interface AuditHour { at: number; label: string; title: string; counts: Record<ResultKey, number>; complete: boolean }

/**
 * Son 24 saat, saat başlarına göre. İlk ve son sütun kısmi saattir; bu yüzden her kayıt tam bir sütunda sayılır.
 * Istanbul'un UTC farkı tam saat olduğu için saat başları UTC ile aynıdır.
 */
export function auditHours(events: Pick<ActivityEvent, 'occurredAt' | 'result'>[], now: number, since: number | null): AuditHour[] {
  const first = Math.floor((now - 24 * HOUR) / HOUR) * HOUR
  const hours = Array.from({ length: Math.floor(now / HOUR) - first / HOUR + 1 }, (_, index) => {
    const at = first + index * HOUR
    return { at, label: formatTime(at), title: formatShortDay(hospitalLocalTime(new Date(at).toISOString())) + ', ' + formatTime(at) + '–' + formatTime(at + HOUR),
      counts: { SUCCESS: 0, FAILURE: 0, DENIED: 0, OTHER: 0 }, complete: since === null || at >= since }
  })
  for (const event of events) {
    const hour = hours[Math.floor((Date.parse(event.occurredAt) - first) / HOUR)]
    if (hour) hour.counts[resultKey(event.result)]++
  }
  return hours
}
