import { assertResponse, httpJson, object } from '../sprintWorkflows/http.ts'
import type { AnalyticsService, BedCapacity, Dashboard, StaffActivity } from './model.ts'

const arrays = (value: Record<string, unknown>, ...names: string[]) => names.every(name => Array.isArray(value[name]))
const section = (value: unknown) => value === null || value === undefined || object(value)

export function createHttpAnalyticsService(requests: Record<keyof AnalyticsService, typeof fetch>): AnalyticsService {
  const read = (request: typeof fetch, path: string, { from, to }: { from: string; to: string }, signal: AbortSignal) =>
    httpJson(request, path + '?' + new URLSearchParams({ from, to }), { signal })
  return {
    async dashboard(range, signal) {
      const value = await read(requests.dashboard, '/dashboard', range, signal)
      assertResponse(object(value) && arrays(value, 'alerts')
        && ['patients', 'appointments', 'admissions', 'beds', 'staff', 'laboratory'].every(name => section(value[name])))
      return value as unknown as Dashboard
    },
    async staffActivity(range, signal) {
      const value = await read(requests.staffActivity, '/staff/activity', range, signal)
      assertResponse(object(value) && arrays(value, 'dates', 'doctors')
        && (value.doctors as unknown[]).every(doctor => object(doctor) && arrays(doctor, 'coverage', 'dailyMinutes', 'dailyAppointments', 'shiftMinutes')))
      return value as unknown as StaffActivity
    },
    async bedCapacity(range, signal) {
      const value = await read(requests.bedCapacity, '/bed-capacity', range, signal)
      assertResponse(object(value) && object(value.totals) && arrays(value, 'wards', 'departments', 'floors', 'rooms', 'trend', 'alerts'))
      return value as unknown as BedCapacity
    },
  }
}
