import { readApiProblem } from '../apiProblem.ts'
import { isPatientId } from '../patients/validation.ts'

const messages: Record<string, string> = {
  SLOT_UNAVAILABLE: 'That slot is no longer available. Choose another time.',
  PATIENT_ALREADY_BOOKED: 'The patient already has an appointment at this time.',
  SELF_DEACTIVATION: 'You cannot deactivate your own account.',
  SELF_ROLE_CHANGE: 'You cannot change your own role.',
  LAST_ADMINISTRATOR: 'At least one Administrator account must remain active.',
  DOCTOR_ASSIGNMENT_CONFLICT: 'Only physicians can be assigned to an active department.',
  ADMINISTRATOR_PERMISSIONS_LOCKED: 'Administrator permissions cannot be changed.',
  APPOINTMENT_STATE_CONFLICT: 'This appointment has changed and is no longer eligible for that action.',
  ENCOUNTER_STATE_CONFLICT: 'This examination has changed and is no longer eligible for that action.',
  CONCURRENT_UPDATE: 'This record has changed. Reload before saving again.',
  RECORD_LOCKED: 'This examination has been completed. Its note is read-only.',
  INTEGRATION_PENDING: 'This operation needs backend persistence that is currently unavailable.',
  CLINICAL_NOTE_NOT_FOUND: 'No examination note has been saved.',
}
const statusMessages: Record<number, string> = {
  400: 'The server rejected these details. Check the form and try again.',
  401: 'Your session has expired. Sign in again.',
  403: 'You do not have permission to perform this operation.',
  404: 'The selected record was not found.',
  409: 'The record or its availability has changed. Reload and try again.',
  413: 'The file is too large. Select a PDF of up to 5 MiB.',
  415: 'Select a supported PDF file.',
}

export class WorkflowError extends Error {
  readonly code: string
  readonly fields: string[]
  readonly fieldMessages: Record<string, string>

  constructor(message: string, code = 'invalid', fields: string[] = [], fieldMessages: Record<string, string> = {}) {
    super(message)
    this.code = code
    this.fields = fields
    this.fieldMessages = fieldMessages
  }
}

export function workflowFieldMessage(error: WorkflowError | undefined, name: string) {
  if (!error?.fields.some(field => field === name || field.startsWith(name + '[') || field.startsWith(name + '.'))) return
  return Object.hasOwn(error.fieldMessages, name) ? error.fieldMessages[name] : 'The server rejected this field. Check its value.'
}

export function workflowMessage(error: unknown) {
  return error instanceof WorkflowError ? error.message : 'Unable to complete the operation. Please try again.'
}

export function pathId(id: string) {
  // Demo kimlikleri gerçek uç noktalara gönderilmeden burada reddedilir.
  if (!isPatientId(id)) throw new WorkflowError('Select a valid server record.')
  return id
}

export function jsonBody(body: object) {
  return { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
}

export function assertResponse(ok: unknown): asserts ok {
  if (!ok) throw new WorkflowError('The server returned an unexpected response.', 'response')
}

export function listOf<T>(value: unknown, valid: (item: unknown) => item is T): T[] {
  assertResponse(Array.isArray(value) && value.every(valid))
  return value
}

export function object(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

export async function httpResponse(request: typeof fetch, path: string, init: RequestInit = {}) {
  const headers = new Headers(init.headers)
  headers.set('Accept', 'application/json, application/problem+json, application/pdf')
  const timeout = AbortSignal.timeout(15000)
  const signal = init.signal ? AbortSignal.any([init.signal, timeout]) : timeout
  let response: Response
  try {
    response = await request('/api/v1' + path, { ...init, headers, credentials: 'omit', cache: 'no-store', signal })
  } catch {
    init.signal?.throwIfAborted()
    throw new WorkflowError('Unable to reach the server. Check your connection and try again.', 'network')
  }
  init.signal?.throwIfAborted()
  if (!response.ok) {
    const problem = await readApiProblem(response, init.signal ?? undefined)
    const code = problem?.code
    const fields = problem?.errors?.flatMap(item => object(item) && typeof item.field === 'string' ? [item.field] : [])
    const invalidPdf = response.status === 400 && code === 'VALIDATION_FAILED'
      && problem?.errors?.some(item => object(item) && item.field === 'file' && item.code === 'InvalidPdf')
    const duplicateDepartment = path === '/departments' && init.method === 'POST'
      && response.status === 400 && code === 'VALIDATION_FAILED'
      && problem?.errors?.some(item => object(item) && item.field === 'name' && item.code === 'Unique')
    // Ham problem metni hasta verisi içerebilir. Yalnızca bilinen kod ve alan adlarını kullanıyoruz.
    throw new WorkflowError((code && Object.hasOwn(messages, code) ? messages[code] : statusMessages[response.status])
      ?? 'The service is temporarily unavailable. Try again later.', code ?? String(response.status), fields,
    invalidPdf ? { file: 'The file must be a complete PDF document.' }
      : duplicateDepartment ? { name: 'A department with this name already exists.' } : {})
  }
  return response
}

export async function httpJson(request: typeof fetch, path: string, init?: RequestInit): Promise<unknown> {
  const response = await httpResponse(request, path, init)
  try { return await response.json() }
  catch {
    init?.signal?.throwIfAborted()
    throw new WorkflowError('The server returned an unreadable response.', 'response')
  }
}
