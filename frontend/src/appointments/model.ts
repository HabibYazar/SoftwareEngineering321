import { formatDate, hospitalToday } from '../components/time.ts'
import type { Department } from '../staff/departments.ts'
import type { Clinician } from '../staff/types.ts'
import type { PatientQuery } from '../patients/search/model.ts'

export interface PatientChoice { id: string; name: string; details?: string }
export interface HistoricalClinician { id: string; displayName: string }
export interface Slot { startsAt: string; endsAt: string }
export type SlotStatus = 'AVAILABLE' | 'BOOKED' | 'UNAVAILABLE'
/** Günün bir dilimi: yalnızca AVAILABLE seçilebilir; UNAVAILABLE geçmiş veya çalışma saati dışıdır. */
export interface DaySlot extends Slot { status: SlotStatus }
export const slotStatusLabel: Record<SlotStatus, string> = { AVAILABLE: 'Available', BOOKED: 'Booked', UNAVAILABLE: 'Unavailable' }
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
  historicalClinicians?(signal: AbortSignal): Promise<HistoricalClinician[]>
  slots(clinicianId: string, date: string, signal: AbortSignal): Promise<DaySlot[]>
  available(clinicianId: string, date: string, signal: AbortSignal): Promise<Slot[]>
  schedule(filter: { clinicianId?: string; date?: string }, signal: AbortSignal): Promise<ScheduleItem[]>
  book(patientId: string, clinicianId: string, slot: Slot, signal?: AbortSignal): Promise<Appointment>
  cancel(appointmentId: string, signal?: AbortSignal): Promise<Appointment>
  move(appointmentId: string, slot: Slot, signal?: AbortSignal): Promise<Appointment>
}

export const statusLabel: Record<AppointmentStatus, string> = {
  SCHEDULED: 'Scheduled', WAITING: 'Waiting', IN_EXAMINATION: 'In Examination',
  CANCELLED: 'Cancelled', COMPLETED: 'Completed',
}

// V6'da belirlenen hastane takvim günü tarayıcının yerel saat diliminden bağımsızdır.
export function hospitalDate(date = new Date()) {
  return hospitalToday(date)
}

export function isFutureAppointmentDay(startsAt: string, today = hospitalDate()) {
  return hospitalDate(new Date(startsAt)) > today
}

/** Bir anın hastane takvimindeki günü, örneğin 21 Dec 2026. */
export function formatHospitalDate(instant: string | Date) {
  return formatDate(instant)
}

export function slotTime(slot: Slot) {
  return slot.startsAt.slice(11, 16) + '–' + slot.endsAt.slice(11, 16)
}

export function chronological(a: Slot, b: Slot) {
  return Date.parse(a.startsAt) - Date.parse(b.startsAt)
}
