import { isPatientId } from '../patients/validation.ts'
import { assertResponse, httpJson, httpResponse, jsonBody, listOf, object, pathId } from '../sprintWorkflows/http.ts'
import { elementTypes, type BedDetails, type Building, type FacilityMap, type FacilityService, type Floor, type MapElement } from './model.ts'

const whole = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value)
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)
const validBuilding = (value: unknown): value is Building => object(value) && isPatientId(value.id) && typeof value.name === 'string'
  && [value.sortOrder, value.floorCount, value.version].every(whole)
const validFloor = (value: unknown): value is Floor => object(value) && isPatientId(value.id) && isPatientId(value.buildingId)
  && typeof value.building === 'string' && typeof value.name === 'string'
  && [value.level, value.gridWidth, value.gridHeight, value.elementCount, value.version].every(whole)
const validPoints = (value: unknown) => value === undefined
  || Array.isArray(value) && value.every(point => object(point) && finite(point.x) && finite(point.y))
const validElement = (value: unknown): value is MapElement => object(value) && isPatientId(value.id)
  && elementTypes.some(type => type === value.type) && [value.x, value.y, value.width, value.height].every(whole) && validPoints(value.points)

function asMap(value: unknown): FacilityMap {
  assertResponse(object(value) && validFloor(value.floor))
  return { floor: value.floor, elements: listOf(value.elements, validElement) }
}

export function createHttpFacilityService({ read, bed, manage, departments }: {
  read: typeof fetch; bed: typeof fetch; manage: typeof fetch; departments: FacilityService['departments']
}): FacilityService {
  async function saveFloor(path: string, method: string, body: object, signal: AbortSignal) {
    const floor = await httpJson(manage, path, { method, signal, ...jsonBody(body) })
    assertResponse(validFloor(floor))
    return floor
  }
  async function saveBuilding(path: string, method: string, body: object, signal: AbortSignal) {
    const building = await httpJson(manage, path, { method, signal, ...jsonBody(body) })
    assertResponse(validBuilding(building))
    return building
  }
  return {
    departments,
    buildings: async signal => listOf(await httpJson(read, '/facility/buildings', { signal }), validBuilding),
    floors: async signal => listOf(await httpJson(read, '/facility/floors', { signal }), validFloor),
    map: async (floorId, signal) => asMap(await httpJson(read, `/facility/floors/${pathId(floorId)}/map`, { signal })),
    async bed(bedId, signal) {
      const value = await httpJson(bed, '/beds/' + pathId(bedId), { signal })
      assertResponse(object(value) && value.id === bedId && typeof value.label === 'string' && typeof value.status === 'string')
      return value as unknown as BedDetails
    },
    createBuilding: (name, signal) => saveBuilding('/facility/buildings', 'POST', { name }, signal),
    renameBuilding: ({ id, name, version }, signal) => saveBuilding('/facility/buildings/' + pathId(id), 'PUT', { name, version }, signal),
    reorderBuildings: async (buildingIds, signal) => listOf(await httpJson(manage, '/facility/buildings/order', {
      method: 'PUT', signal, ...jsonBody({ buildingIds }),
    }), validBuilding),
    async deleteBuilding(id, signal) { await httpResponse(manage, '/facility/buildings/' + pathId(id), { method: 'DELETE', signal }) },
    createFloor: (input, signal) => saveFloor('/facility/floors', 'POST', input, signal),
    updateFloor: ({ id, ...input }, signal) => saveFloor('/facility/floors/' + pathId(id), 'PUT', input, signal),
    duplicateFloor: async (sourceId, input, signal) => asMap(await httpJson(manage, `/facility/floors/${pathId(sourceId)}/duplicate`, {
      method: 'POST', signal, ...jsonBody(input),
    })),
    async deleteFloor(id, signal) { await httpResponse(manage, '/facility/floors/' + pathId(id), { method: 'DELETE', signal }) },
    async save(floor, elements, signal) {
      const { version, gridWidth, gridHeight } = floor
      return asMap(await httpJson(manage, `/facility/floors/${pathId(floor.id)}/map`, {
        method: 'PUT', signal, ...jsonBody({ version, gridWidth, gridHeight, elements }),
      }))
    },
    async assignDepartment(wardId, departmentId, signal) {
      await httpResponse(manage, `/wards/${pathId(wardId)}/department`, { method: 'PUT', signal, ...jsonBody({ departmentId }) })
    },
  }
}
