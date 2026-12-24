import { t } from '../i18n/language.ts'
import { isDateOnly } from '../components/dateOnly.ts'
import { isPatientId } from '../patients/validation.ts'
import { assertResponse, httpJson, jsonBody, listOf, object, pathId, WorkflowError } from '../sprintWorkflows/http.ts'
import type { WardService } from '../sprintWorkflows/model.ts'
import type { Admission, AdmissionDetails, AdmissionsService } from './model.ts'

type AdmissionDto = Admission & { patientId: string; bedId: string; wardId: string }
const timestamp = (value: unknown): value is string => typeof value === 'string' && Number.isFinite(Date.parse(value))

function isAdmission(row: unknown): row is AdmissionDto {
  return object(row) && isPatientId(row.id) && isPatientId(row.patientId) && isPatientId(row.wardId)
    && isPatientId(row.bedId) && typeof row.patientName === 'string' && typeof row.wardName === 'string'
    && typeof row.bedLabel === 'string' && timestamp(row.admittedAt)
    && (row.dischargedAt === undefined || timestamp(row.dischargedAt) && Date.parse(row.dischargedAt) >= Date.parse(row.admittedAt))
    && (row.responsiblePhysicianId === undefined || isPatientId(row.responsiblePhysicianId) && typeof row.responsiblePhysicianName === 'string')
    && (row.reason === undefined || typeof row.reason === 'string')
    && (row.dischargeSummary === undefined || typeof row.dischargeSummary === 'string' && row.dischargedAt !== undefined)
}

// #361: the server trims the texts; the request carries them as typed.
const detailsBody = ({ reason, responsiblePhysicianId }: AdmissionDetails) =>
  ({ reason, responsiblePhysicianId: pathId(responsiblePhysicianId) })

export function createHttpAdmissionsService(read: typeof fetch, manage: typeof fetch, wards: WardService): AdmissionsService {
  return {
    async list(signal) {
      const rows = listOf(await httpJson(read, '/admissions', { signal }), isAdmission)
      assertResponse(rows.every(row => row.dischargedAt === undefined) && new Set(rows.map(row => row.id)).size === rows.length)
      return rows
    },
    async patients(query, signal) {
      const value = query.value.trim().replace(/\s+/g, ' ')
      if (query.mode === 'nationalId' ? !/^\d{11}$/.test(value) : value.length < 2 || value.length > 150 || /^\d{11}$/.test(value)) {
        throw new WorkflowError(query.mode === 'nationalId' ? t('Enter an 11-digit national ID.')
          : t('Enter a patient name of 2–150 characters, or use the national ID search.'))
      }
      return listOf(await httpJson(manage, '/admissions/patient-lookup?' + new URLSearchParams({ query: value }), { signal }),
        (row): row is { id: string; fullName: string; dateOfBirth: string } =>
          object(row) && isPatientId(row.id) && typeof row.fullName === 'string' && isDateOnly(row.dateOfBirth))
        .map(row => ({ id: row.id, name: row.fullName, details: row.dateOfBirth }))
    },
    async availableBeds(signal) {
      return (await wards.list(signal)).filter(ward => ward.active).flatMap(ward =>
        ward.beds.filter(bed => bed.status === 'AVAILABLE').map(bed => ({
          id: bed.id, name: bed.label, wardId: ward.id, wardName: ward.name,
        })))
    },
    async admit(patientId, bedId, signal, details) {
      const row = await httpJson(manage, '/admissions', {
        method: 'POST', signal, ...jsonBody({ patientId: pathId(patientId), bedId: pathId(bedId), ...(details ? detailsBody(details) : {}) }),
      })
      assertResponse(isAdmission(row) && row.patientId === patientId && row.bedId === bedId && row.dischargedAt === undefined)
      return row
    },
    async discharge(id, signal, dischargeSummary) {
      const row = await httpJson(manage, '/admissions/' + pathId(id) + '/discharge', {
        method: 'POST', signal, ...(dischargeSummary === undefined ? {} : jsonBody({ dischargeSummary })),
      })
      assertResponse(isAdmission(row) && row.id === id && row.dischargedAt)
      return row
    },
    async physicians(signal) {
      return listOf(await httpJson(manage, '/admissions/physicians', { signal }),
        (row): row is { id: string; displayName: string; role: string } =>
          object(row) && isPatientId(row.id) && typeof row.displayName === 'string' && Boolean(row.displayName.trim()) && typeof row.role === 'string')
        .map(({ id, displayName, role }) => ({ id, name: displayName, role }))
    },
    async updateDetails(id, details, signal) {
      const row = await httpJson(manage, '/admissions/' + pathId(id), { method: 'PUT', signal, ...jsonBody(detailsBody(details)) })
      assertResponse(isAdmission(row) && row.id === id && row.dischargedAt === undefined
        && row.responsiblePhysicianId === details.responsiblePhysicianId)
      return row
    },
  }
}
