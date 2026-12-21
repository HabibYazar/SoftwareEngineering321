import { hospitalDate, statusLabel, type ScheduleItem } from '../appointments/model.ts'
import type { ApiAuditService } from '../admin/httpAdminService.ts'
import type { Shift } from '../admin/shifts/model.ts'

export function counts(labels: string[]) {
  const map = new Map<string, number>()
  for (const label of labels) map.set(label, (map.get(label) ?? 0) + 1)
  return [...map].map(([label,value]) => ({ label,value })).sort((a,b) => b.value - a.value)
}

export function appointmentsBy(rows: ScheduleItem[], doctors: {id:string;department:string}[]) {
  const departments = new Map(doctors.map(d => [d.id,d.department]))
  return {
    doctors: counts(rows.map(row => row.clinicianId)).map(({label:id,value})=>({
      label:rows.find(row=>row.clinicianId===id)!.clinicianName,value,
    })),
    departments: counts(rows.map(row => departments.get(row.clinicianId) ?? 'Unassigned')),
    statuses: counts(rows.map(row => statusLabel[row.status])),
  }
}

export function duties(shifts: Shift[], day: string, now = Date.now()) {
  const today = shifts.filter(row => hospitalDate(new Date(row.startsAt)) <= day
    && hospitalDate(new Date(Date.parse(row.endsAt)-1)) >= day)
  const scheduled = new Set(today.map(row => row.clinicianId))
  const active = new Set(today.filter(row => Date.parse(row.startsAt) <= now && now < Date.parse(row.endsAt)).map(row => row.clinicianId))
  return { scheduled, active, types: counts(today.map(row => row.type)) }
}

// Audit filters use hospital dates. Page through both dates and apply the exact interval locally.
export async function activity(service: ApiAuditService, signal: AbortSignal, now = Date.now()) {
  const start = now - 86400000
  const bins = Array<number>(12).fill(0)
  const seen = new Set<number>()
  // Every read is itself audited. Check the overlap against the last event
  // of the preceding page, allowing newer events to move offsets forward.
  let tail: number | undefined
  let total = 0
  for (let offset=0; ; ) {
    signal.throwIfAborted()
    const page = await service.search({from:hospitalDate(new Date(start)),to:hospitalDate(new Date(now)),limit:500,offset},signal)
    const overlap = tail === undefined ? 0 : page.items.findIndex(item=>item.id===tail)+1
    if (page.offset !== offset || (tail !== undefined && (!overlap || page.total-total !== overlap-1)))
      throw new Error('Activity changed. Refresh to retry.')
    total = page.total
    for (const item of page.items.slice(overlap)) {
      if (seen.has(item.id)) throw new Error('Activity changed. Refresh to retry.')
      seen.add(item.id)
      const time = Date.parse(item.occurredAt)
      if (!Number.isFinite(time)) throw new Error('Invalid timestamp')
      if (time > start && time <= now) bins[Math.floor((time-start-1)/7200000)]++
    }
    offset += page.items.length
    if (offset === total) break
    if (page.items.length <= overlap || page.items.length < 2 || offset > total || offset >= 10000)
      throw new Error('Incomplete activity data')
    tail = page.items.at(-1)!.id
    offset--
  }
  return bins.map((value,i) => ({value,label:new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Istanbul',hour:'2-digit',minute:'2-digit'}).format(start+i*7200000)}))
}
