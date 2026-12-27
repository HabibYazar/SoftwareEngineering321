import { t } from '../i18n/language.ts'
import type { AppointmentService, ScheduleItem } from '../appointments/model.ts'
import type { AdmissionsService } from '../admissions/model.ts'
import type { ClinicalNote, ClinicalRecordsService } from '../clinicalRecords/model.ts'
import type { LabOrderHttpClient } from '../laboratory/httpLabOrders.ts'
import type { BedStatus, WardInventoryService } from '../wards/inventory.ts'
import type { ShiftService } from '../admin/shifts/model.ts'
import type { AnalyticsService } from '../analytics/model.ts'
import type { FacilityService } from '../facility/model.ts'

export interface PastExamination {
  id: string; date: string; clinicianName: string; status: 'IN_EXAMINATION' | 'COMPLETED'
  visitDate?: string; appointmentId?: string; physicianId?: string
  diagnosis?: string; icd10Code?: string; hasClinicalNote: boolean; note?: ClinicalNote | null
}
export interface ExaminationService {
  checkIn(id: string): Promise<void>
  start(id: string): Promise<ScheduleItem>
  complete(id: string): Promise<ScheduleItem>
  previous(patientId: string, signal: AbortSignal): Promise<PastExamination[]>
}

export type EncounterRow = ScheduleItem & { encounterId: string; status: PastExamination['status'] }
export type ExaminationSummary = PastExamination & {
  appointmentId: string; patientId: string; physicianId: string; completedAt?: string
}
export interface EncounterService {
  start(row: ScheduleItem, signal: AbortSignal): Promise<EncounterRow>
  complete(row: ScheduleItem, signal: AbortSignal): Promise<EncounterRow>
  previous(patientId: string, signal: AbortSignal): Promise<ExaminationSummary[]>
}
export const workingDays = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'] as const
export interface WorkingHours { day: typeof workingDays[number]; start: string; end: string }
export interface WorkingHoursService {
  doctors(signal: AbortSignal): Promise<{ id: string; name: string }[]>
  list(clinicianId: string, signal: AbortSignal): Promise<WorkingHours[]>
  /** `loaded` is the schedule the edit started from; a schedule changed since then is not overwritten (CONCURRENT_UPDATE). */
  save(clinicianId: string, ranges: WorkingHours[], signal?: AbortSignal, loaded?: WorkingHours[]): Promise<void>
}
export interface LabTest { code: string; name: string; unit: string; min: number; max: number }
export type LabFlag = 'LOW' | 'NORMAL' | 'HIGH'
export type LabOrder = {
  id: string; encounterId: string; patientId: string; patientName: string; test: LabTest
  requestedAt: string
} & ({ status: 'REQUESTED' } | { status: 'COMPLETED'; value: number; note: string; flag: LabFlag; resultAt: string })
export interface LaboratoryService {
  catalog(signal: AbortSignal): Promise<LabTest[]>
  byEncounter(encounterId: string, patientId: string, signal: AbortSignal): Promise<LabOrder[]>
  request(encounterId: string, patientId: string, testCode: string): Promise<void>
  worklist(signal: AbortSignal): Promise<LabOrder[]>
  result(id: string, value: number, note: string): Promise<void>
}
export interface Ward {
  id: string; name: string
  active?: boolean; departmentId?: string; department?: string; statusCounts?: Record<BedStatus, number>
  beds: { id: string; label: string; occupied: boolean; status: BedStatus; reason?: string; version?: number; room?: string }[]
}
export interface WardService { list(signal: AbortSignal): Promise<Ward[]> }

export interface SprintServices {
  mode: 'http' | 'demo' | 'unavailable'
  appointments: AppointmentService | null
  clinical: ClinicalRecordsService | null
  examinations: ExaminationService | null
  encounters: EncounterService | null
  hours: WorkingHoursService | null
  laboratory: LaboratoryService | null
  labOrders?: LabOrderHttpClient
  wards: WardService | null
  wardInventory?: WardInventoryService
  shifts?: ShiftService
  admissions: AdmissionsService | null
  /** Demo modunda yoktur: yapay veriyle analiz gösterilmez. */
  analytics?: AnalyticsService
  facility?: FacilityService
  demoPdf?: () => File
}

export function sortedHistory<T extends PastExamination>(entries: T[]) {
  return [...entries].sort((a, b) => Date.parse(b.visitDate ?? b.date) - Date.parse(a.visitDate ?? a.date))
}

export function wardStatusCounts(ward: Ward): Record<BedStatus, number> {
  if (ward.statusCounts) return ward.statusCounts
  const counts = { AVAILABLE: 0, OCCUPIED: 0, CLEANING: 0, OUT_OF_SERVICE: 0 }
  for (const bed of ward.beds) counts[bed.status]++
  return counts
}

export function wardCapacity(ward: Ward) {
  const { OCCUPIED, AVAILABLE } = wardStatusCounts(ward)
  return { occupied: OCCUPIED, available: AVAILABLE, total: ward.beds.length }
}

export function isOutsideRange(test: LabTest, value: number) {
  return classifyLabValue(test, value) !== 'NORMAL'
}

export function classifyLabValue(test: LabTest, value: number): LabFlag {
  if (value < test.min) return 'LOW'
  if (value > test.max) return 'HIGH'
  return 'NORMAL'
}

export function validLabResultValue(value: number) {
  return Number.isFinite(value) && value >= 0 && Number(value.toFixed(4)) === value
}

export function workingHoursError(ranges: WorkingHours[]) {
  const quarterHour = /^(?:[01]\d|2[0-3]):(?:00|15|30|45)$/
  if (ranges.some(range => !workingDays.includes(range.day) || !quarterHour.test(range.start)
    || !quarterHour.test(range.end) || range.start >= range.end)) {
    return t('Choose a day and quarter-hour times with an end after the start.')
  }
  for (const day of workingDays) {
    const sorted = ranges.filter(range => range.day === day).sort((a, b) => a.start.localeCompare(b.start))
    if (sorted.some((range, index) => index > 0 && sorted[index - 1].end > range.start)) {
      return t('Working hours overlap on {0}.', t(day))
    }
  }
  return ''
}
