import type { PatientChoice } from '../appointments/model.ts'
import type { PatientQuery } from '../patients/search/model.ts'

export interface Admission {
  id: string
  patientName: string
  wardName: string
  bedLabel: string
  admittedAt: string
  dischargedAt?: string
  /** #361 (US-23): absent on admissions created before the details were introduced. */
  responsiblePhysicianId?: string
  responsiblePhysicianName?: string
  /** Clinical text: the server sends it only to accounts that manage admissions (not to the Receptionist). */
  reason?: string
  dischargeSummary?: string
}

/** #361: required with a new admission and changeable during the stay. */
export interface AdmissionDetails { reason: string; responsiblePhysicianId: string }
export interface AdmissionPhysician { id: string; name: string; role?: string }
export const maxAdmissionReason = 1000
export const maxDischargeSummary = 4000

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
  admit(patientId: string, bedId: string, signal: AbortSignal, details?: AdmissionDetails): Promise<Admission>
  discharge(admissionId: string, signal: AbortSignal, dischargeSummary?: string): Promise<Admission>
  /** #361: present when the service supports admission details; the forms then require them. */
  physicians?(signal: AbortSignal): Promise<AdmissionPhysician[]>
  updateDetails?(admissionId: string, details: AdmissionDetails, signal: AbortSignal): Promise<Admission>
}
