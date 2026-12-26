import { t } from '../i18n/language.ts'
import type { DepartmentService } from '../staff/departments.ts'
import type { StaffService } from '../staff/types.ts'
import type { PatientSearchService } from '../patients/search/model.ts'
import { isPatientId } from '../patients/validation.ts'
import { assertResponse, httpJson, jsonBody, listOf, object, pathId, WorkflowError } from '../sprintWorkflows/http.ts'
import { chronological, slotStatusLabel, type Appointment, type AppointmentService, type DaySlot, type ScheduleItem, type Slot, type HistoricalClinician } from './model.ts'

const endpoint = '/appointments'
const realStatuses = ['SCHEDULED', 'WAITING', 'IN_EXAMINATION', 'CANCELLED', 'COMPLETED', 'NO_SHOW']

function isSlot(value: unknown): value is Slot {
  if (!object(value)) return false
  const { startsAt, endsAt } = value
  const offset = /(?:Z|[+-]\d{2}:\d{2})$/
  return typeof startsAt === 'string' && typeof endsAt === 'string' && offset.test(startsAt) && offset.test(endsAt)
    && Date.parse(startsAt) % 900000 === 0 && Date.parse(endsAt) - Date.parse(startsAt) === 900000
}

function isDaySlot(value: unknown): value is DaySlot {
  return object(value) && typeof value.status === 'string' && Object.hasOwn(slotStatusLabel, value.status) && isSlot(value)
}

function isAppointment(value: unknown): value is Appointment {
  if (!object(value)) return false
  return isPatientId(value.id) && isPatientId(value.patientId) && isPatientId(value.clinicianId)
    && typeof value.status === 'string' && realStatuses.includes(value.status) && isSlot(value)
}

function isScheduleItem(value: unknown): value is ScheduleItem {
  if (!object(value)) return false
  return typeof value.patientName === 'string' && typeof value.clinicianName === 'string' && isAppointment(value)
}

export function createHttpAppointmentService(request: typeof fetch, dependencies: {
  patientSearch: PatientSearchService; staff: StaffService; departments: DepartmentService; accessToken: string
}): AppointmentService {
  async function mutation(path: string, signal?: AbortSignal, body?: object) {
    const data = await httpJson(request, endpoint + path, { method: 'POST', signal, ...(body && jsonBody(body)) })
    assertResponse(isAppointment(data))
    return data
  }

  return {
    async patients(query, signal) {
      try {
        return (await dependencies.patientSearch.search(query, dependencies.accessToken, signal))
          .map(patient => ({ id: patient.id, name: patient.firstName + ' ' + patient.lastName }))
      } catch (error) {
        signal.throwIfAborted()
        throw new WorkflowError(error instanceof Error ? error.message : t('Unable to search patients.'))
      }
    },
    async departments(signal) {
      try { return await dependencies.departments.list(signal) }
      catch (error) { signal.throwIfAborted(); throw new WorkflowError(error instanceof Error ? error.message : t('Unable to load departments.')) }
    },
    async clinicians(department, signal) {
      try { return await dependencies.staff.listClinicians(department, signal) }
      catch (error) { signal.throwIfAborted(); throw new WorkflowError(error instanceof Error ? error.message : t('Unable to load doctors.')) }
    },
    async historicalClinicians(signal) {
      const rows = await httpJson(request, endpoint + '/history-clinicians', { signal })
      return listOf(rows, (value: unknown): value is HistoricalClinician =>
        object(value) && isPatientId(value.id)
        && typeof value.displayName === 'string'
        && value.displayName.trim().length > 0
        && (value.bookable === undefined || typeof value.bookable === 'boolean'))
    },
    async slots(clinicianId, date, signal) {
      const query = new URLSearchParams({ clinicianId: pathId(clinicianId), date })
      return listOf(await httpJson(request, endpoint + '/slots?' + query, { signal }), isDaySlot).sort(chronological)
    },
    async available(clinicianId, date, signal) {
      const query = new URLSearchParams({ clinicianId: pathId(clinicianId), date })
      return listOf(
        await httpJson(request, endpoint + '/available-slots?' + query, { signal }),
        isSlot
      ).sort(chronological)
    },
    async schedule({ clinicianId, date }, signal) {
      const query = new URLSearchParams()
      if (clinicianId) query.set('clinicianId', pathId(clinicianId))
      if (date) query.set('date', date)
      const rows = listOf(await httpJson(request, endpoint + (query.size ? '?' + query : ''), { signal }), isScheduleItem)
      const expectedClinician = clinicianId ?? rows[0]?.clinicianId
      assertResponse(rows.every(row => row.clinicianId === expectedClinician))
      // Sunucu yanıtındaki olası ek alanlar muayene kimliği olarak kullanılmaz.
      return rows.sort(chronological).map(({ id, patientId, patientName, clinicianId, clinicianName, startsAt, endsAt, status }) => ({
        id, patientId, patientName, clinicianId, clinicianName, startsAt, endsAt, status,
      }))
    },
    async book(patientId, clinicianId, { startsAt, endsAt }, signal) {
      const result = await mutation('', signal, { patientId: pathId(patientId), clinicianId: pathId(clinicianId), startsAt, endsAt })
      assertResponse(result.patientId === patientId && result.clinicianId === clinicianId && result.status === 'SCHEDULED'
        && Date.parse(result.startsAt) === Date.parse(startsAt))
      return result
    },
    async cancel(appointmentId, signal) {
      const result = await mutation('/' + pathId(appointmentId) + '/cancel', signal)
      assertResponse(result.id === appointmentId && result.status === 'CANCELLED')
      return result
    },
    async checkIn(appointmentId, signal) {
      const result = await mutation('/' + pathId(appointmentId) + '/check-in', signal)
      assertResponse(result.id === appointmentId && result.status === 'WAITING')
      return result
    },
    async markNoShow(appointmentId, signal) {
      const result = await mutation('/' + pathId(appointmentId) + '/no-show', signal)
      assertResponse(result.id === appointmentId && result.status === 'NO_SHOW')
      return result
    },
    async move(appointmentId, { startsAt, endsAt }, signal) {
      const result = await mutation('/' + pathId(appointmentId) + '/reschedule', signal, { startsAt, endsAt })
      assertResponse(result.id === appointmentId && result.status === 'SCHEDULED' && Date.parse(result.startsAt) === Date.parse(startsAt))
      return result
    },
  }
}
