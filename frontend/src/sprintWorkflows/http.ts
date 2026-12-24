import { t } from '../i18n/language.ts'
import { readApiProblem } from '../apiProblem.ts'
import { isPatientId } from '../patients/validation.ts'
import { usernameHint } from '../auth/username.ts'

const messages: Record<string, string> = {
  SLOT_UNAVAILABLE: 'That slot is no longer available. Choose another time.',
  PATIENT_ALREADY_BOOKED: 'The patient already has an appointment at this time.',
  DIAGNOSIS_REQUIRED: 'Save an examination note with a diagnosis before completing the examination.',
  FUTURE_APPOINTMENT: 'This appointment can be started on its scheduled day or later.',
  BED_NOT_AVAILABLE: 'That bed is no longer available. Choose another bed.',
  ADMISSION_STATE_CONFLICT: 'This admission has changed. Refresh the admissions list before retrying.',
  BED_STATUS_CONFLICT: 'The bed or ward is no longer eligible for that change. Refresh and try again.',
  BED_HAS_HISTORY: 'This bed has admission history and cannot be removed.',
  FLOOR_NOT_EMPTY: 'Remove every element from this floor before deleting it.',
  FLOOR_NOT_FOUND: 'This floor no longer exists. Reload the map.',
  MAP_PLACEMENT_CONFLICT: 'A bed can only stand in a room of its own ward. Reload the map and try again.',
  AUDIT_EVENT_NOT_FOUND: 'This audit event was not found.',
  LAB_REQUEST_STATE_CONFLICT: 'This request has changed. Refresh the laboratory list before retrying.',
  SHIFT_OVERLAP: 'This shift overlaps another shift for the same physician.',
  SHIFT_STAFF_NOT_PHYSICIAN: 'Shifts can only be assigned to Physician or Doctor staff.',
  SELF_DEACTIVATION: 'You cannot deactivate your own account.',
  SELF_ROLE_CHANGE: 'You cannot change your own role.',
  LAST_ADMINISTRATOR: 'At least one Administrator account must remain active.',
  DOCTOR_ASSIGNMENT_CONFLICT: 'Only physicians can be assigned to an active department.',
  ADMINISTRATOR_PERMISSIONS_LOCKED: 'Administrator permissions cannot be changed.',
  APPOINTMENT_STATE_CONFLICT: 'This appointment has changed and is no longer eligible for that action.',
  ENCOUNTER_STATE_CONFLICT: 'This examination has changed and is no longer eligible for that action.',
  CONCURRENT_UPDATE: 'This record has changed. Reload before saving again.',
  RECORD_LOCKED: 'This examination has been completed. Its note is read-only.',
  INTEGRATION_PENDING: 'This operation is currently unavailable.',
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
  return Object.hasOwn(error.fieldMessages, name) ? t(error.fieldMessages[name]) : t('The server rejected this field. Check its value.')
}

export function workflowMessage(error: unknown) {
  return error instanceof WorkflowError ? t(error.message) : t('Unable to complete the operation. Please try again.')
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
  if (!headers.has('Accept')) headers.set('Accept', 'application/json, application/problem+json, application/pdf')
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
    const usernameError = /^\/staff-accounts(?:\/[^/]+)?$/.test(path) && (init.method === 'POST' || init.method === 'PUT')
      && response.status === 400 && code === 'VALIDATION_FAILED'
      ? problem?.errors?.find(item => object(item) && item.field === 'username') : undefined
    const usernameMessage = object(usernameError) && (usernameError.code === 'Unique' ? t('That username is already in use.')
      : usernameError.code === 'Pattern' || usernameError.code === 'NotBlank' ? usernameHint : undefined)
    const statusReasonError = response.status === 400 && code === 'VALIDATION_FAILED'
      && problem?.errors?.some(item => object(item) && item.field === 'statusReason' && item.code === 'NotBlank')
    const shiftEndError = response.status === 400 && code === 'VALIDATION_FAILED'
      && problem?.errors?.some(item => object(item) && item.field === 'endsAt' && item.code === 'END_BEFORE_START')
    // Aynı kod taburcuda da gelir; orada hastanın yatışı değişmiştir. Yalnızca yeni yatışta "zaten yatıyor" demektir.
    const alreadyAdmitted = path === '/admissions' && init.method === 'POST' && response.status === 409 && code === 'ADMISSION_STATE_CONFLICT'
    // Ham problem metni hasta verisi içerebilir. Yalnızca bilinen kod ve alan adlarını kullanıyoruz.
    throw new WorkflowError((statusReasonError ? t('Enter a reason for an out-of-service bed.')
      : shiftEndError ? t('The shift end must be after the start.')
      : alreadyAdmitted ? t('This patient already has an active admission.')
      : code && Object.hasOwn(messages, code) ? t(messages[code]) : t(statusMessages[response.status]))
      ?? t('The service is temporarily unavailable. Try again later.'), code ?? String(response.status), fields,
    invalidPdf ? { file: t('The file must be a complete PDF document.') }
      : duplicateDepartment ? { name: 'A department with this name already exists.' }
      : usernameMessage ? { username: usernameMessage } : {})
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
