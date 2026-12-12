import type { AppointmentService, ScheduleItem } from '../appointments/model.ts'
import type { ClinicalNote, ClinicalRecordsService } from '../clinicalRecords/model.ts'

export interface PastExamination {
  id: string; date: string; clinicianName: string; note: ClinicalNote | null
}
export interface ExaminationService {
  checkIn(id: string): Promise<void>
  start(id: string): Promise<ScheduleItem>
  complete(id: string): Promise<ScheduleItem>
  previous(patientId: string, signal: AbortSignal): Promise<PastExamination[]>
}
export const workingDays = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'] as const
export interface WorkingHours { day: typeof workingDays[number]; start: string; end: string }
export interface WorkingHoursService {
  doctors(signal: AbortSignal): Promise<{ id: string; name: string }[]>
  list(clinicianId: string, signal: AbortSignal): Promise<WorkingHours[]>
  save(clinicianId: string, ranges: WorkingHours[]): Promise<void>
}
export interface LabTest { code: string; name: string; unit: string; min: number; max: number }
export interface LabOrder {
  id: string; encounterId: string; patientId: string; patientName: string; test: LabTest
  status: 'REQUESTED' | 'COMPLETED'; value?: number; note?: string
}
export interface LaboratoryService {
  catalog(signal: AbortSignal): Promise<LabTest[]>
  byEncounter(encounterId: string, patientId: string, signal: AbortSignal): Promise<LabOrder[]>
  request(encounterId: string, patientId: string, testCode: string): Promise<void>
  worklist(signal: AbortSignal): Promise<LabOrder[]>
  result(id: string, value: number, note: string): Promise<void>
}
export interface Ward { id: string; name: string; beds: { id: string; label: string; occupied: boolean }[] }
export interface WardService { list(signal: AbortSignal): Promise<Ward[]> }

export interface SprintServices {
  mode: 'http' | 'demo' | 'unavailable'
  appointments: AppointmentService | null
  clinical: ClinicalRecordsService | null
  examinations: ExaminationService | null
  hours: WorkingHoursService | null
  laboratory: LaboratoryService | null
  wards: WardService | null
  demoPdf?: () => File
}

export function sortedHistory(entries: PastExamination[]) {
  return [...entries].sort((a, b) => Date.parse(b.date) - Date.parse(a.date))
}

export function wardCapacity(ward: Ward) {
  const occupied = ward.beds.filter(bed => bed.occupied).length
  return { occupied, available: ward.beds.length - occupied, total: ward.beds.length }
}

export function isOutsideRange(test: LabTest, value: number) {
  return value < test.min || value > test.max
}

export function workingHoursError(ranges: WorkingHours[]) {
  const quarterHour = /^(?:[01]\d|2[0-3]):(?:00|15|30|45)$/
  if (ranges.some(range => !workingDays.includes(range.day) || !quarterHour.test(range.start)
    || !quarterHour.test(range.end) || range.start >= range.end)) {
    return 'Choose a day and quarter-hour times with an end after the start.'
  }
  for (const day of workingDays) {
    const sorted = ranges.filter(range => range.day === day).sort((a, b) => a.start.localeCompare(b.start))
    if (sorted.some((range, index) => index > 0 && sorted[index - 1].end > range.start)) {
      return 'Working hours overlap on ' + day + '.'
    }
  }
  return ''
}
