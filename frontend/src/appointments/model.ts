import { formatDateOnly } from '../components/dateOnly.ts'
import type { Department } from '../staff/departments.ts'
import type { Clinician } from '../staff/types.ts'
import type { PatientQuery } from '../patients/search/model.ts'

export interface PatientChoice { id: string; name: string; details?: string }
export interface Slot { startsAt: string; endsAt: string }
export type AppointmentStatus = 'SCHEDULED' | 'WAITING' | 'IN_EXAMINATION' | 'CANCELLED' | 'COMPLETED'
export interface Appointment extends Slot {
  id: string
  patientId: string
  clinicianId: string
  status: AppointmentStatus
}
export interface ScheduleItem extends Appointment {
  patientName: string
  clinicianName: string
  encounterId?: string
}
export interface AppointmentService {
  patients(query: PatientQuery, signal: AbortSignal): Promise<PatientChoice[]>
  departments(signal: AbortSignal): Promise<Department[]>
  clinicians(department: string, signal: AbortSignal): Promise<Clinician[]>
  available(clinicianId: string, date: string, signal: AbortSignal): Promise<Slot[]>
  schedule(filter: { clinicianId?: string; date?: string }, signal: AbortSignal): Promise<ScheduleItem[]>
  book(patientId: string, clinicianId: string, slot: Slot, signal?: AbortSignal): Promise<Appointment>
  cancel(appointmentId: string, signal?: AbortSignal): Promise<Appointment>
  move(appointmentId: string, slot: Slot, signal?: AbortSignal): Promise<Appointment>
}

export const statusLabel: Record<AppointmentStatus, string> = {
  SCHEDULED: 'Scheduled', WAITING: 'Waiting', IN_EXAMINATION: 'In examination',
  CANCELLED: 'Cancelled', COMPLETED: 'Completed',
}

// V6'da belirlenen hastane takvim günü tarayıcının yerel saat diliminden bağımsızdır.
export function hospitalDate(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en', {
    timeZone: 'Europe/Istanbul', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(date)
  const get = (type: string) => parts.find(part => part.type === type)?.value
  return get('year') + '-' + get('month') + '-' + get('day')
}

export function isFutureAppointmentDay(startsAt: string, today = hospitalDate()) {
  return hospitalDate(new Date(startsAt)) > today
}

/** Bir anı hastane takvim gününe çevirip GG.AA.YYYY olarak gösterir. */
export function formatHospitalDate(instant: string | Date) {
  return formatDateOnly(hospitalDate(typeof instant === 'string' ? new Date(instant) : instant))
}

export function slotTime(slot: Slot) {
  const clock = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Istanbul', hour: '2-digit', minute: '2-digit' })
  return clock.format(new Date(slot.startsAt)) + '–' + clock.format(new Date(slot.endsAt))
}

export function chronological(a: Slot, b: Slot) {
  return Date.parse(a.startsAt) - Date.parse(b.startsAt)
}
