import type { ApiAuditEntry } from '../admin/httpAdminService.ts'
import type { Shift } from '../admin/shifts/model.ts'
import type { AppointmentService } from '../appointments/model.ts'
import { adjacentCalendarDate } from '../components/dateOnly.ts'
import { workingDays, type WorkingHours, type WorkingHoursService } from '../sprintWorkflows/model.ts'

const QUARTER = 900_000
export const minutesOf = (clock: string) => Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3))
export const dayStart = (day: string) => Date.parse(day + 'T00:00:00+03:00')
export const weekdayOf = (day: string) => workingDays[(new Date(day + 'T12:00:00Z').getUTCDay() + 6) % 7]

/** Run requests a few at a time so a wide chart never floods the server. */
export async function pooled<T, R>(items: T[], work: (item: T) => Promise<R>, limit = 6): Promise<R[]> {
  const results = Array<R>(items.length)
  let next = 0
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const index = next++
      results[index] = await work(items[index])
    }
  }))
  return results
}

/**
 * Bookable 15-minute slots of one clinician on one day, before any booking. The server offers slots inside
 * weekly hours and shifts, counts overlapping periods once and drops incomplete quarters. This does the same.
 */
export function slotCapacity(day: string, hours: WorkingHours[], shifts: Pick<Shift, 'startsAt' | 'endsAt'>[]) {
  const midnight = dayStart(day), end = midnight + 86_400_000
  const slots = new Set<number>()
  const periods = [
    ...hours.filter(row => row.day === weekdayOf(day)).map(row => [midnight + minutesOf(row.start) * 60_000, midnight + minutesOf(row.end) * 60_000]),
    ...shifts.map(row => [Math.max(midnight, Date.parse(row.startsAt)), Math.min(end, Date.parse(row.endsAt))]),
  ]
  for (const [from, to] of periods)
    for (let at = Math.ceil(from / QUARTER) * QUARTER; at + QUARTER <= to; at += QUARTER) slots.add(at)
  return slots.size
}

export type LoadCell = { day: string; capacity: number; booked: number }
export type LoadRow = { id: string; name: string; cells: LoadCell[] }

/**
 * Booking load for future days. It subtracts the free slots from the capacity, so no appointment or patient
 * record is opened and no patient-view audit entry is created.
 */
export async function bookingLoad(services: { hours: WorkingHoursService; appointments: AppointmentService }, doctors: { id: string; name: string }[],
  shifts: Shift[], from: string, days: number, signal: AbortSignal): Promise<LoadRow[]> {
  const dates = Array.from({ length: days }, (_, i) => adjacentCalendarDate(from, i)!)
  const hours = await pooled(doctors, doctor => services.hours.list(doctor.id, signal))
  const jobs = doctors.flatMap((doctor, row) => dates.map(day => ({ doctor, row, day,
    capacity: slotCapacity(day, hours[row], shifts.filter(shift => shift.clinicianId === doctor.id)) })))
  const cells = await pooled(jobs, async job => {
    signal.throwIfAborted()
    const free = job.capacity ? (await services.appointments.available(job.doctor.id, job.day, signal)).length : 0
    return { day: job.day, capacity: job.capacity, booked: Math.max(0, job.capacity - free) }
  })
  return doctors.map((doctor, row) => ({ ...doctor, cells: cells.filter((_, i) => jobs[i].row === row) }))
}

export const auditGroups = ['Records', 'Accounts and access', 'Denied or failed'] as const
export type AuditGroup = typeof auditGroups[number]
export function auditGroup(event: Pick<ApiAuditEntry, 'action' | 'category' | 'result'>): AuditGroup {
  if (event.result === 'FAILURE' || event.action === 'LOGIN_FAILURE' || event.action === 'PERMISSION_DENIED') return 'Denied or failed'
  return event.category === 'DATA' ? 'Records' : 'Accounts and access'
}

/** Two-hour buckets for the last 24 hours, split by the kind of event. A bucket that starts before `since` is not complete. */
export function auditBuckets(events: Pick<ApiAuditEntry, 'occurredAt' | 'action' | 'category' | 'result'>[], now = Date.now(), since: number | null = null) {
  const start = now - 86_400_000
  const bins = Array.from({ length: 12 }, (_, i) => ({ at: start + i * 7_200_000, values: [0, 0, 0],
    complete: since === null || start + i * 7_200_000 >= since }))
  for (const event of events) {
    const time = Date.parse(event.occurredAt)
    if (time > start && time <= now) bins[Math.floor((time - start - 1) / 7_200_000)].values[auditGroups.indexOf(auditGroup(event))]++
  }
  return bins
}

/** Distinct doctors working at each half hour of each weekday. */
export function weeklyCoverage(team: { ranges: WorkingHours[] }[], step = 60) {
  return workingDays.map(day => Array.from({ length: 1440 / step }, (_, i) => team.filter(member =>
    member.ranges.some(range => range.day === day && minutesOf(range.start) < (i + 1) * step && minutesOf(range.end) > i * step)).length))
}
