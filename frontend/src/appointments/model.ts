import { formatDate, hospitalToday } from '../components/time.ts'
import type { Department } from '../staff/departments.ts'
import type { Clinician } from '../staff/types.ts'
import type { PatientQuery } from '../patients/search/model.ts'

export interface PatientChoice { id: string; name: string; details?: string }
/** `bookable` is false for a doctor who can no longer be booked (FR-12.8): deactivated, other role or no department. */
export interface HistoricalClinician { id: string; displayName: string; bookable?: boolean }
export interface Slot { startsAt: string; endsAt: string }
export type SlotStatus = 'AVAILABLE' | 'BOOKED' | 'UNAVAILABLE'
/** Günün bir dilimi: yalnızca AVAILABLE seçilebilir; UNAVAILABLE geçmiş veya çalışma saati dışıdır. */
export interface DaySlot extends Slot { status: SlotStatus }
export const slotStatusLabel: Record<SlotStatus, string> = { AVAILABLE: 'Available', BOOKED: 'Booked', UNAVAILABLE: 'Unavailable' }
export type AppointmentStatus = 'SCHEDULED' | 'WAITING' | 'IN_EXAMINATION' | 'CANCELLED' | 'COMPLETED' | 'NO_SHOW'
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
  /** US-16 (#112, #361): the patient has arrived (SCHEDULED or today's NO_SHOW -> WAITING). */
  checkIn?(appointmentId: string, signal?: AbortSignal): Promise<Appointment>
  /** US-16 (#361): the patient did not come (SCHEDULED after its start time -> NO_SHOW). */
  markNoShow?(appointmentId: string, signal?: AbortSignal): Promise<Appointment>
}

export const statusLabel: Record<AppointmentStatus, string> = {
  SCHEDULED: 'Scheduled', WAITING: 'Waiting', IN_EXAMINATION: 'In Examination',
  CANCELLED: 'Cancelled', COMPLETED: 'Completed', NO_SHOW: 'No-show',
}

/** US-16 (#361): a scheduled appointment whose start time has passed may be marked No-Show. */
export function mayMarkNoShow(row: Pick<Appointment, 'status' | 'startsAt'>, now = Date.now()) {
  return row.status === 'SCHEDULED' && Date.parse(row.startsAt) <= now
}

/** US-16: arrival is recorded on the day of the appointment, also for a No-Show patient who comes late. */
export function mayCheckIn(row: Pick<Appointment, 'status' | 'startsAt'>, today = hospitalDate()) {
  return (row.status === 'SCHEDULED' || row.status === 'NO_SHOW') && hospitalDate(new Date(row.startsAt)) === today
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
