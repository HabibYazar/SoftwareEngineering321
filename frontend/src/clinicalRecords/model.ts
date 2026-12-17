import type { AppointmentStatus } from '../appointments/model.ts'

export interface NoteInput { complaint: string; findings: string; diagnosis?: string; icd10Code?: string }
export interface ClinicalNote extends NoteInput { encounterId: string; patientId: string; diagnosis: string; editable: boolean; updatedAt: string }
export interface DiagnosisCode { code: string; title: string }
export const allergyTypes = ['DRUG', 'FOOD', 'OTHER'] as const
export interface Allergy { type: typeof allergyTypes[number]; substance: string; notes?: string }
export interface HistoryInput {
  chronicConditions: string[]; previousIllnesses: string[]; surgeries: string[]; allergies: Allergy[]; version: number
}
export interface History extends HistoryInput { patientId: string; hasAllergies: boolean; hasDrugAllergies: boolean; lastUpdatedAt: string | null }
export interface MedicationInput { name: string; dosage?: string; startDate: string; endDate?: string; notes?: string }
export interface Medication extends MedicationInput { id: string; status: 'CURRENT' | 'PAST'; version: number }
export const reportTypes = ['SICK_LEAVE', 'HEALTH', 'OTHER'] as const
export interface ReportInput { type: typeof reportTypes[number]; title: string; reportDate: string; content?: string }
export interface Report extends ReportInput {
  id: string; authorId: string; authorName: string; createdAt: string
  attachment?: { fileName: string; size: number; sha256: string }
}
export interface ClinicalRecordsService {
  codes(signal: AbortSignal): Promise<DiagnosisCode[]>
  note(encounterId: string, patientId: string, signal: AbortSignal): Promise<ClinicalNote | null>
  saveNote(encounterId: string, patientId: string, input: NoteInput, signal?: AbortSignal): Promise<ClinicalNote>
  history(patientId: string, signal: AbortSignal): Promise<History>
  saveHistory(patientId: string, input: HistoryInput, signal?: AbortSignal): Promise<History>
  medications(patientId: string, signal: AbortSignal): Promise<Medication[]>
  saveMedication(patientId: string, input: MedicationInput, previous?: Medication, signal?: AbortSignal): Promise<Medication>
  reports(patientId: string, signal: AbortSignal): Promise<Report[]>
  report(patientId: string, id: string, signal: AbortSignal): Promise<Report>
  saveReport(patientId: string, input: ReportInput, file?: File, signal?: AbortSignal): Promise<Report>
  download(patientId: string, id: string, signal?: AbortSignal): Promise<Blob>
}

export function emptyHistory(patientId: string): History {
  return { patientId, chronicConditions: [], previousIllnesses: [], surgeries: [], allergies: [],
    hasAllergies: false, hasDrugAllergies: false, version: 0, lastUpdatedAt: null }
}

export function compareReports(a: Report, b: Report) {
  return a.reportDate.localeCompare(b.reportDate) || a.createdAt.localeCompare(b.createdAt)
}

export function compareMedications(a: Medication, b: Medication) {
  return a.status.localeCompare(b.status) || b.startDate.localeCompare(a.startDate)
}
export function isClinicalNoteEditable(status: AppointmentStatus, editable?: boolean, errorCode?: string) {
  return status === 'IN_EXAMINATION' && editable !== false
    && errorCode !== 'RECORD_LOCKED' && errorCode !== 'ACCESS_DENIED' && errorCode !== '403'
}
export function hasSavedDiagnosis(note: Pick<ClinicalNote, 'diagnosis' | 'icd10Code' | 'updatedAt'> | null | undefined) {
  return !!note?.updatedAt && !!(note.diagnosis?.trim() || note.icd10Code?.trim())
}
