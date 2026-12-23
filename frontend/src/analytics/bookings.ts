import { hasPermission, type GrantedCodes } from '../auth/permissions.ts'
import type { Role } from '../auth/types.ts'
import { adjacentCalendarDate } from '../components/dateOnly.ts'
import type { DateRange } from '../components/dateRange.ts'
import { noDepartment, type DoctorActivity, type StatusTotals } from './model.ts'

/** GET /staff/activity hekim dizini izni ister. */
export const canSeeBookings = (role: Role, granted?: GrantedCodes) => hasPermission(role, 'viewDoctors', granted)

export const maxCompared = 5
export type StatusKey = Exclude<keyof StatusTotals, 'total'>

/** Bugün ve sonraki altı gün. */
export const nextSevenDays = (today: string): DateRange => ({ from: today, to: adjacentCalendarDate(today, 6) ?? today })

export const departmentOf = (doctor: Pick<DoctorActivity, 'department'>) => doctor.department ?? noDepartment

export function departmentNames(doctors: DoctorActivity[]) {
  return [...new Set(doctors.map(departmentOf))].sort((a, b) => a.localeCompare(b, 'tr'))
}

export interface BookingFilters { department: string; doctor: string }
export function bookingRows(doctors: DoctorActivity[], { department, doctor }: BookingFilters) {
  return doctors.filter(item => (!department || departmentOf(item) === department) && (!doctor || item.id === doctor))
    .map(item => ({ doctor: item, days: item.dailyAppointments, total: item.dailyAppointments.reduce((sum, count) => sum + count, 0) }))
    .sort((a, b) => b.total - a.total || a.doctor.displayName.localeCompare(b.doctor.displayName, 'tr'))
}

/** Seçim sırası korunur; yanıtta artık bulunmayan hekim için satır uydurulmaz. */
export function comparedDoctors(doctors: DoctorActivity[], ids: string[]) {
  const byId = new Map(doctors.map(doctor => [doctor.id, doctor]))
  return ids.slice(0, maxCompared).flatMap(id => byId.get(id) ?? [])
}
