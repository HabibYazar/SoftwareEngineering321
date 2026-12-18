import { isPatientId } from '../../patients/validation.ts'
import { assertResponse, httpJson, jsonBody, listOf, object, pathId } from '../../sprintWorkflows/http.ts'
import { workingDays, type WorkingHours, type WorkingHoursService } from '../../sprintWorkflows/model.ts'

type ClinicianDto = { id: string; displayName: string; department: string }
type RangeDto = { dayOfWeek: number; start: string; end: string }

const time = (value: unknown): value is string => typeof value === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value)
const isClinician = (value: unknown): value is ClinicianDto => object(value) && isPatientId(value.id)
  && typeof value.displayName === 'string' && typeof value.department === 'string'
const isRange = (value: unknown): value is RangeDto => object(value) && Number.isInteger(value.dayOfWeek)
  && (value.dayOfWeek as number) >= 1 && (value.dayOfWeek as number) <= 7 && time(value.start) && time(value.end)

function ranges(value: unknown): WorkingHours[] {
  assertResponse(object(value))
  // API ISO gün numarası kullanır (1 = Pazartesi … 7 = Pazar).
  return listOf(value.ranges, isRange).map(range => ({ day: workingDays[range.dayOfWeek - 1], start: range.start, end: range.end }))
}

// Doktor listesi dizinden (DOCTOR_DIRECTORY_VIEW), saatler yönetim izniyle (DEPARTMENT_MANAGE) okunur ve yazılır.
export function createHttpWorkingHoursService(directory: typeof fetch, manage: typeof fetch): WorkingHoursService {
  return {
    async doctors(signal) {
      const rows = listOf(await httpJson(directory, '/staff', { signal }), isClinician)
      const unique = new Map(rows.map(row => [row.id, { id: row.id, name: row.displayName + ' · ' + row.department }]))
      return [...unique.values()]
    },
    async list(clinicianId, signal) {
      return ranges(await httpJson(manage, '/staff/' + pathId(clinicianId) + '/working-hours', { signal }))
    },
    async save(clinicianId, next, signal) {
      const body = { ranges: next.map(range => ({ dayOfWeek: workingDays.indexOf(range.day) + 1, start: range.start, end: range.end })) }
      ranges(await httpJson(manage, '/staff/' + pathId(clinicianId) + '/working-hours', { signal, method: 'PUT', ...jsonBody(body) }))
    },
  }
}
