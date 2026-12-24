import type { ScheduleItem } from '../appointments/model.ts'
import { isPatientId } from '../patients/validation.ts'
import { assertResponse, httpJson, jsonBody, listOf, object, pathId, WorkflowError } from '../sprintWorkflows/http.ts'
import { sortedHistory, type EncounterRow, type EncounterService, type ExaminationSummary } from '../sprintWorkflows/model.ts'

type EncounterStatus = EncounterRow['status']
type AppointmentContext = Pick<ScheduleItem, 'id' | 'patientId' | 'clinicianId'>

type EncounterDto = {
  id: string; appointmentId: string; patientId: string; physicianId: string
  status: EncounterStatus; startedAt: string; completedAt?: string
}
type SummaryDto = Omit<EncounterDto, 'id'> & {
  encounterId: string; physicianName: string; visitDate?: string; diagnosis?: string; icd10Code?: string; hasClinicalNote: boolean
}
const timestamp = (value: unknown): value is string => typeof value === 'string' && Number.isFinite(Date.parse(value))
const optionalText = (value: unknown) => value === undefined || typeof value === 'string'

function hasEncounterContext(value: Record<string, unknown>) {
  return isPatientId(value.appointmentId) && isPatientId(value.patientId) && isPatientId(value.physicianId)
    && timestamp(value.startedAt)
    && (value.status === 'IN_EXAMINATION' && value.completedAt === undefined
      || value.status === 'COMPLETED' && timestamp(value.completedAt) && Date.parse(value.completedAt) >= Date.parse(value.startedAt))
}

function isSummary(value: unknown): value is SummaryDto {
  return object(value) && isPatientId(value.encounterId) && hasEncounterContext(value) && typeof value.physicianName === 'string'
    && (value.visitDate === undefined || timestamp(value.visitDate))
    && typeof value.hasClinicalNote === 'boolean' && optionalText(value.diagnosis) && optionalText(value.icd10Code)
    && distinctEncounterId(value.encounterId, value)
}

function distinctEncounterId(id: string, context: { appointmentId?: unknown; patientId?: unknown; physicianId?: unknown }) {
  return [context.appointmentId, context.patientId, context.physicianId]
    .every(value => typeof value !== 'string' || value.toLowerCase() !== id.toLowerCase())
}

function matchesAppointment(row: AppointmentContext, context: Pick<EncounterDto, 'appointmentId' | 'patientId' | 'physicianId'>) {
  return context.appointmentId === row.id && context.patientId === row.patientId && context.physicianId === row.clinicianId
}

export function recoverEncounter(row: ScheduleItem, entries: ExaminationSummary[]): EncounterRow | undefined {
  if (row.status !== 'SCHEDULED' && row.status !== 'IN_EXAMINATION' && row.status !== 'COMPLETED') return
  const matches = entries.filter(entry => entry.appointmentId === row.id)
  const [match] = matches
  if (matches.length !== 1 || !matchesAppointment(row, match)
    || !isPatientId(match.id) || !distinctEncounterId(match.id, match)
    || (row.status === 'COMPLETED' && match.status !== 'COMPLETED')) return
  return { ...row, encounterId: match.id, status: match.status }
}

export function shouldReconcileEncounter(error: unknown) {
  return error instanceof WorkflowError
    && ['ENCOUNTER_STATE_CONFLICT', 'network', 'response', '500', '502', '503', '504'].includes(error.code)
}

export function examinationAction(status: ScheduleItem['status'], _demo: boolean) {
  // V27 / #361: a checked-in (WAITING) patient is examined like a scheduled one; the backend accepts both.
  if (status === 'SCHEDULED' || status === 'WAITING') return 'start'
  if (status === 'IN_EXAMINATION') return 'complete'
}

export function createHttpEncounterService(write: typeof fetch, read: typeof fetch): EncounterService {
  async function previous(patientId: string, signal: AbortSignal) {
    const rows = listOf(await httpJson(read, '/patients/' + pathId(patientId) + '/examinations', { signal }), isSummary)
    assertResponse(rows.every(row => row.patientId === patientId) && new Set(rows.map(row => row.encounterId)).size === rows.length)
    return sortedHistory(rows.map(row => ({
      id: row.encounterId, appointmentId: row.appointmentId, patientId: row.patientId, physicianId: row.physicianId,
      status: row.status, date: row.startedAt, ...(row.visitDate === undefined ? {} : { visitDate: row.visitDate }),
      completedAt: row.completedAt, clinicianName: row.physicianName,
      diagnosis: row.diagnosis, icd10Code: row.icd10Code, hasClinicalNote: row.hasClinicalNote,
    })))
  }

  async function transition(row: ScheduleItem, status: EncounterStatus, signal: AbortSignal): Promise<EncounterRow> {
    const appointmentId = pathId(row.id)
    const patientId = pathId(row.patientId)
    const physicianId = pathId(row.clinicianId)
    const start = status === 'IN_EXAMINATION'
    if (start ? row.status !== 'SCHEDULED' && row.status !== 'WAITING' : row.status !== 'IN_EXAMINATION') {
      throw new WorkflowError('This appointment is no longer eligible for that examination action.', 'ENCOUNTER_STATE_CONFLICT')
    }
    const encounterId = start ? undefined : pathId(row.encounterId ?? '')
    if (encounterId && !distinctEncounterId(encounterId, { appointmentId, patientId, physicianId })) {
      throw new WorkflowError('Select a valid examination record.')
    }
    const data = await httpJson(write, '/encounters' + (encounterId ? '/' + encounterId : ''), {
      method: start ? 'POST' : 'PATCH', signal, ...jsonBody(start ? { appointmentId } : { status }),
    })
    assertResponse(object(data) && isPatientId(data.id) && hasEncounterContext(data) && data.status === status
      && data.appointmentId === appointmentId && data.patientId === patientId && data.physicianId === physicianId
      && distinctEncounterId(data.id, data) && (start || data.id === encounterId))
    return { ...row, encounterId: data.id, status }
  }

  return {
    async start(row, signal) {
      try {
        return await transition(row, 'IN_EXAMINATION', signal)
      } catch (error) {
        if ((row.status !== 'SCHEDULED' && row.status !== 'WAITING') || !shouldReconcileEncounter(error)) throw error
        // A lost or conflicting POST may already have created this appointment's encounter.
        let recovered
        try { recovered = recoverEncounter(row, await previous(row.patientId, signal)) }
        catch { signal.throwIfAborted() }
        if (recovered) return recovered
        throw error
      }
    },
    complete: (row, signal) => transition(row, 'COMPLETED', signal),
    previous,
  }
}
