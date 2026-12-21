import { hospitalDate, statusLabel, type ScheduleItem } from '../appointments/model.ts'
import type { ApiAuditService } from '../admin/httpAdminService.ts'
import { activityEvents } from './auditActivity.ts'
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
  const midnight=Date.parse(day+'T00:00:00+03:00')
  const coverage=Array.from({length:24},(_,hour)=>{
    const at=midnight+hour*3600000
    return new Set(today.filter(s=>Date.parse(s.startsAt)<=at && at<Date.parse(s.endsAt)).map(s=>s.clinicianId)).size
  })
  return { scheduled, active, coverage, types: counts(today.map(row => row.type)) }
}

/** Two-hour totals. Intervals that could not be read in full are left out and `since` says where the rest starts. */
export async function activity(service: ApiAuditService, signal: AbortSignal, now = Date.now()) {
  const start = now - 86400000
  const { events, since } = await activityEvents(service, signal, now)
  const bins = Array.from({length:12},(_,i)=>({at:start+i*7200000,value:0}))
  for (const item of events) bins[Math.floor((Date.parse(item.occurredAt)-start-1)/7200000)].value++
  const complete = bins.filter(bin=>since===null||bin.at>=since)
  return { since: since===null ? null : complete[0]?.at ?? now, items: complete.map(({at,value}) => ({value,label:hospitalClock(at)})) }
}
export const hospitalClock = (at: number) => new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Istanbul',hour:'2-digit',minute:'2-digit'}).format(at)
