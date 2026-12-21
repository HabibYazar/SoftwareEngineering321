import { isPatientId } from '../../patients/validation.ts'
import { assertResponse, httpJson, httpResponse, jsonBody, listOf, object, pathId, WorkflowError } from '../../sprintWorkflows/http.ts'
import { shiftDuration, shiftLabels, type ShiftService, type ShiftType } from './model.ts'

type ShiftDto = { id: string; physicianId: string; physicianName: string; shiftType: ShiftType; startsAt: string
  endsAt: string; durationHours: number; note?: string | null; version: number }
const time = (value: unknown): value is string => typeof value === 'string' && Number.isFinite(Date.parse(value))
const version = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0

function isShift(row: unknown): row is ShiftDto {
  return object(row) && isPatientId(row.id) && isPatientId(row.physicianId) && typeof row.physicianName === 'string'
    && typeof row.shiftType === 'string' && Object.hasOwn(shiftLabels, row.shiftType)
    && time(row.startsAt) && time(row.endsAt) && Date.parse(row.endsAt) > Date.parse(row.startsAt)
    && row.durationHours === shiftDuration(row.startsAt, row.endsAt)
    && (row.note == null || typeof row.note === 'string') && version(row.version)
}

export function createHttpShiftService(request: typeof fetch, doctors: ShiftService['doctors']): ShiftService {
  return {
    doctors,
    async list(signal, window) {
      const query = window ? '?' + new URLSearchParams(window as Record<string, string>) : ''
      const rows = listOf(await httpJson(request, '/shifts' + query, { signal }), isShift)
      assertResponse(new Set(rows.map(row => row.id)).size === rows.length)
      return rows.map(row => ({ id: row.id, clinicianId: row.physicianId, clinicianName: row.physicianName, type: row.shiftType,
        startsAt: row.startsAt, endsAt: row.endsAt, durationHours: row.durationHours, note: row.note ?? undefined, version: row.version }))
    },
    async save(input, signal, id) {
      if (id && !version(input.version)) throw new WorkflowError('Refresh the shift list before editing this shift.')
      const body = {
        physicianId: pathId(input.clinicianId), shiftType: input.type, startsAt: input.startsAt, note: input.note ?? null,
        ...(input.durationHours === undefined ? { endsAt: input.endsAt } : { durationHours: input.durationHours }),
        ...(id ? { version: input.version } : {}),
      }
      const row = await httpJson(request, id ? '/shifts/' + pathId(id) : '/shifts', {
        method: id ? 'PUT' : 'POST', signal, ...jsonBody(body),
      })
      assertResponse(isShift(row) && (!id || row.id === id) && row.physicianId === input.clinicianId
        && row.shiftType === input.type && Date.parse(row.startsAt) === Date.parse(input.startsAt)
        && Date.parse(row.endsAt) === Date.parse(input.endsAt))
    },
    async remove(id, signal) {
      await httpResponse(request, '/shifts/' + pathId(id), { method: 'DELETE', signal })
    },
  }
}
