import { isPatientId } from '../patients/validation.ts'
import { assertResponse, httpJson, jsonBody, object, pathId, WorkflowError } from '../sprintWorkflows/http.ts'

const statuses = ['REQUESTED', 'PROCESSING', 'COMPLETED', 'CANCELLED'] as const
interface OrderDto {
  id: string; encounterId: string; testCode: string; status: typeof statuses[number]
}
interface ResultInput {
  resultValue: string; unit: string; note?: string
}
interface ResultDto extends ResultInput {
  id: string; recordedAt: string; referenceRange?: string; outOfRange?: boolean
}
const text = (value: unknown, max: number): value is string => typeof value === 'string' && value.length <= max

function isOrder(value: unknown): value is OrderDto {
  return object(value) && isPatientId(value.id) && isPatientId(value.encounterId) && text(value.testCode, 50)
    && statuses.some(status => status === value.status)
}

function isResult(value: unknown): value is ResultDto {
  return object(value) && isPatientId(value.id) && text(value.resultValue, 128) && text(value.unit, 32)
    && typeof value.recordedAt === 'string' && Number.isFinite(Date.parse(value.recordedAt))
    && (value.note === undefined || text(value.note, 500))
    && (value.referenceRange === undefined || typeof value.referenceRange === 'string')
    && (value.outOfRange === undefined || typeof value.outOfRange === 'boolean')
}

// These operations are defined in OpenAPI. The user workflows also need a catalog,
// a worklist and examination-scoped order lookup before HTTP mode can offer them.
export function createLabOrderHttpClient(requestOrder: typeof fetch, enterResult: typeof fetch, readResult: typeof fetch) {
  return {
    async request(encounterId: string, testCode: string, signal: AbortSignal) {
      pathId(encounterId)
      if (!testCode.trim() || !text(testCode, 50)) throw new WorkflowError('Select a test from the catalog.')
      const order = await httpJson(requestOrder, '/lab-orders', { method: 'POST', signal, ...jsonBody({ encounterId, testCode }) })
      assertResponse(isOrder(order) && order.encounterId === encounterId && order.testCode === testCode && order.status === 'REQUESTED')
      return order
    },
    async record(orderId: string, input: ResultInput, signal: AbortSignal) {
      const path = '/lab-orders/' + pathId(orderId) + '/results'
      if (!text(input.resultValue, 128) || !input.resultValue.trim() || !Number.isFinite(Number(input.resultValue))
        || Number(input.resultValue) < 0 || !text(input.unit, 32) || !input.unit.trim()
        || (input.note !== undefined && !text(input.note, 500))) throw new WorkflowError('Enter a valid result for the selected test.')
      const result = await httpJson(enterResult, path, { method: 'POST', signal, ...jsonBody(input) })
      assertResponse(isResult(result))
      return result
    },
    async result(orderId: string, signal: AbortSignal) {
      const result = await httpJson(readResult, '/lab-orders/' + pathId(orderId) + '/results', { signal })
      assertResponse(isResult(result))
      return result
    },
  }
}

export type LabOrderHttpClient = ReturnType<typeof createLabOrderHttpClient>
