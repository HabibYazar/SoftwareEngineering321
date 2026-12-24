import { language } from '../i18n/language.ts'
import { isPatientId } from '../patients/validation.ts'
import { assertResponse, httpJson, jsonBody, listOf, object, pathId, WorkflowError } from '../sprintWorkflows/http.ts'
import { validLabResultValue, type LaboratoryService, type LabFlag, type LabOrder, type LabTest } from '../sprintWorkflows/model.ts'

// #153: the laboratory workflows against the real backend (GET /lab-tests, GET /lab-orders/pending,
// GET /lab-orders?encounterId=, POST /lab-orders, POST /lab-orders/{id}/results). The server stores the request,
// copies unit and reference range and classifies the value; the client never sends a flag.

const flags: readonly LabFlag[] = ['LOW', 'NORMAL', 'HIGH']
const text = (value: unknown, max: number): value is string => typeof value === 'string' && value.trim() !== '' && value.length <= max
const number = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)
const instant = (value: unknown): value is string => typeof value === 'string' && Number.isFinite(Date.parse(value))

interface TestDto { code: string; name: string; nameTr: string; unit: string; referenceLow: number; referenceHigh: number }
interface ResultDto { resultValue: string; note?: string; flag: LabFlag; recordedAt: string; unit: string; referenceLow: number; referenceHigh: number }
interface OrderDto {
  id: string; encounterId: string; patientId: string; patientName: string; status: 'REQUESTED' | 'COMPLETED'
  requestedAt: string; test: TestDto; result?: ResultDto
}

function isTest(value: unknown): value is TestDto {
  return object(value) && text(value.code, 20) && text(value.name, 100) && text(value.nameTr, 100) && text(value.unit, 20)
    && number(value.referenceLow) && number(value.referenceHigh)
}

function isResult(value: unknown): value is ResultDto {
  return object(value) && text(value.resultValue, 128) && Number.isFinite(Number(value.resultValue))
    && (value.note === undefined || (typeof value.note === 'string' && value.note.length <= 500))
    && flags.some(flag => flag === value.flag) && instant(value.recordedAt) && text(value.unit, 20)
    && number(value.referenceLow) && number(value.referenceHigh)
}

function isOrder(value: unknown): value is OrderDto {
  if (!object(value) || !isPatientId(value.id) || !isPatientId(value.encounterId) || !isPatientId(value.patientId)
    || !text(value.patientName, 300) || !instant(value.requestedAt) || !isTest(value.test)) return false
  if (value.status === 'REQUESTED') return value.result === undefined
  return value.status === 'COMPLETED' && isResult(value.result)
}

function test(dto: TestDto): LabTest {
  return { code: dto.code, name: language() === 'tr' ? dto.nameTr : dto.name, unit: dto.unit, min: dto.referenceLow, max: dto.referenceHigh }
}

function order(dto: OrderDto): LabOrder {
  const base = { id: dto.id, encounterId: dto.encounterId, patientId: dto.patientId, patientName: dto.patientName, requestedAt: dto.requestedAt }
  if (dto.status === 'REQUESTED' || !dto.result) return { ...base, test: test(dto.test), status: 'REQUESTED' }
  // A completed result keeps the unit and range that were copied when it was entered.
  const recorded = { ...test(dto.test), unit: dto.result.unit, min: dto.result.referenceLow, max: dto.result.referenceHigh }
  return { ...base, test: recorded, status: 'COMPLETED', value: Number(dto.result.resultValue), note: dto.result.note ?? '',
    flag: dto.result.flag, resultAt: dto.result.recordedAt }
}

export function createHttpLaboratoryService(requests: {
  catalog: typeof fetch; worklist: typeof fetch; enter: typeof fetch; view: typeof fetch; order: typeof fetch
}): LaboratoryService {
  return {
    async catalog(signal) {
      return listOf(await httpJson(requests.catalog, '/lab-tests', { signal }), isTest).map(test)
    },
    async byEncounter(encounterId, patientId, signal) {
      const path = '/lab-orders?encounterId=' + encodeURIComponent(pathId(encounterId))
      const rows = listOf(await httpJson(requests.view, path, { signal }), isOrder)
      assertResponse(rows.every(row => row.encounterId === encounterId && row.patientId === patientId))
      return rows.map(order)
    },
    async request(encounterId, patientId, testCode) {
      pathId(encounterId)
      if (!text(testCode, 20)) throw new WorkflowError('Select a test from the catalog.')
      const created = await httpJson(requests.order, '/lab-orders', { method: 'POST', ...jsonBody({ encounterId, testCode }) })
        // FR-19.4: sözleşmede bu uçtaki 409 CONFLICT, aynı testin bu muayenede zaten beklediğini bildirir.
        .catch(error => { throw error instanceof WorkflowError && error.code === 'CONFLICT'
          ? new WorkflowError('This test is already pending for this examination.', error.code) : error })
      assertResponse(isOrder(created) && created.encounterId === encounterId && created.patientId === patientId
        && created.test.code === testCode && created.status === 'REQUESTED')
    },
    async worklist(signal) {
      return listOf(await httpJson(requests.worklist, '/lab-orders/pending', { signal }), isOrder).map(order)
    },
    async result(id, value, note) {
      if (!validLabResultValue(value) || note.length > 500) {
        throw new WorkflowError('Enter a nonnegative result with up to four decimal places and a note of up to 500 characters.')
      }
      const body: Record<string, unknown> = { resultValue: String(value) }
      if (note.trim()) body.note = note.trim()
      const saved = await httpJson(requests.enter, '/lab-orders/' + pathId(id) + '/results', { method: 'POST', ...jsonBody(body) })
      assertResponse(object(saved) && saved.id === id && isResult(saved))
    },
  }
}
