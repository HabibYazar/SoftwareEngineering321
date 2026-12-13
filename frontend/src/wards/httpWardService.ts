import { isPatientId } from '../patients/validation.ts'
import { assertResponse, httpJson, listOf, object } from '../sprintWorkflows/http.ts'
import type { Ward, WardService } from '../sprintWorkflows/model.ts'

const validBed = (value: unknown): value is Ward['beds'][number] =>
  object(value) && isPatientId(value.id) && typeof value.label === 'string'
  && value.label.trim().length > 0 && typeof value.occupied === 'boolean'

const validWard = (value: unknown): value is Ward =>
  object(value) && isPatientId(value.id) && typeof value.name === 'string'
  && value.name.trim().length > 0 && Array.isArray(value.beds)
  && value.beds.every(validBed)

/** Real REST read-only census. Does not manufacture or cache ward occupancy. */
export function createHttpWardService(request: typeof fetch): WardService {
  return {
    async list(signal) {
      const wards = listOf(await httpJson(request, '/wards', { signal }), validWard)
      const seenWards = new Set<string>()
      const seenBeds = new Set<string>()
      for (const ward of wards) {
        assertResponse(!seenWards.has(ward.id))
        seenWards.add(ward.id)
        for (const bed of ward.beds) {
          assertResponse(!seenBeds.has(bed.id))
          seenBeds.add(bed.id)
        }
      }
      return wards
    },
  }
}
