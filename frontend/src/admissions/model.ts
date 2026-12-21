import type { PatientChoice } from '../appointments/model.ts'
import type { PatientQuery } from '../patients/search/model.ts'

export interface Admission {
  id: string
  patientName: string
  wardName: string
  bedLabel: string
  bedId?: string
  admittedAt: string
  dischargedAt?: string
}

export interface AvailableBed {
  id: string
  name: string
  wardId?: string
  wardName?: string
}

export interface AdmissionsService {
  list(signal: AbortSignal): Promise<Admission[]>
  patients(query: PatientQuery, signal: AbortSignal): Promise<PatientChoice[]>
  availableBeds(signal: AbortSignal): Promise<AvailableBed[]>
  admit(patientId: string, bedId: string, signal: AbortSignal): Promise<Admission>
  discharge(admissionId: string, signal: AbortSignal): Promise<Admission>
}
