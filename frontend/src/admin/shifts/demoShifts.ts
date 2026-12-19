import { WorkflowError } from '../../sprintWorkflows/http.ts'
import { shiftLabels, shiftOverlaps, type Shift, type ShiftService } from './model.ts'

export function createDemoShifts(doctors: { id: string; name: string }[], authorize: (signal: AbortSignal) => void) {
  const shifts = new Map<string, Shift>()
  const service: ShiftService = {
    async doctors(signal) { authorize(signal); return structuredClone(doctors) },
    async list(signal) { authorize(signal); return [...shifts.values()].map(shift => ({ ...shift })) },
    async save(input, signal, id) {
      authorize(signal)
      if (id && !shifts.has(id)) throw new WorkflowError('The shift no longer exists.')
      const { clinicianId, type, startsAt, endsAt } = input
      const start = Date.parse(startsAt)
      const end = Date.parse(endsAt)
      if (!doctors.some(doctor => doctor.id === clinicianId) || !Object.hasOwn(shiftLabels, type)
        || start % 900_000 !== 0 || end % 900_000 !== 0 || end <= start) {
        throw new WorkflowError('Choose a physician and valid quarter-hour times with an end after the start.')
      }
      if (shiftOverlaps(input, [...shifts.values()], id)) {
        throw new WorkflowError('This shift overlaps another shift for the same physician.', 'SHIFT_OVERLAP')
      }
      const key = id ?? 'demo-shift-' + crypto.randomUUID()
      shifts.set(key, { ...input, id: key })
    },
    async remove(id, signal) {
      authorize(signal)
      if (!shifts.delete(id)) throw new WorkflowError('The shift no longer exists.')
    },
  }
  return {
    service,
    includes(clinicianId: string, startsAt: string, endsAt: string) {
      return [...shifts.values()].some(shift => shift.clinicianId === clinicianId
        && Date.parse(shift.startsAt) <= Date.parse(startsAt) && Date.parse(shift.endsAt) >= Date.parse(endsAt))
    },
  }
}
