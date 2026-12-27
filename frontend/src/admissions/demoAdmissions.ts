import { hasPermission, type Permission } from '../auth/permissions.ts'
import type { Role } from '../auth/types.ts'
import { WorkflowError } from '../sprintWorkflows/http.ts'
import { createDemoWardInventory } from '../wards/demoWardInventory.ts'
import type { Admission, AdmissionDetails, AdmissionPhysician, AdmissionsService } from './model.ts'

type DemoAdmission = Omit<Admission, 'patientName'> & { patientId: string; bedId: string }
// #361: synthetic demo physicians for the responsible-physician choice.
const demoPhysicians: AdmissionPhysician[] = [
  { id: 'demo-physician-1', name: 'Dr. Demo Aydın', role: 'Physician' },
  { id: 'demo-physician-2', name: 'Dr. Demo Kaya', role: 'Doctor' },
]
// The screens always send the details; earlier demo callers that send none keep working without them.
function details(input: AdmissionDetails | undefined) {
  if (!input) return {}
  const reason = input.reason.trim()
  const physician = demoPhysicians.find(item => item.id === input.responsiblePhysicianId)
  if (!reason) throw new WorkflowError('Enter the reason for the admission.')
  if (!physician) throw new WorkflowError('Select the responsible physician.')
  return { reason, responsiblePhysicianId: physician.id, responsiblePhysicianName: physician.name }
}

export function createDemoAdmissions(currentRole: () => Role | null, now: () => Date,
  patients: () => { id: string; name: string; nationalId: string }[], seededPatientId: string) {
  const admissions = new Map<string, DemoAdmission>([['demo-admission-1', {
    id: 'demo-admission-1', patientId: seededPatientId, bedId: 'n1', wardName: 'Demo North Ward',
    bedLabel: 'N-01', admittedAt: now().toISOString(), reason: 'Demo observation',
    responsiblePhysicianId: demoPhysicians[0].id, responsiblePhysicianName: demoPhysicians[0].name,
  }]])

  function authorize(permission: Permission, signal: AbortSignal) {
    signal.throwIfAborted()
    if (!hasPermission(currentRole(), permission)) throw new WorkflowError('You do not have permission for this demo operation.', '403')
  }

  const inventory = createDemoWardInventory(authorize)
  function authorizeAdmissionChange(signal: AbortSignal) {
    authorize('manageAdmissions', signal)
  }

  function response(row: DemoAdmission): Admission {
    // Reason and summary are clinical text: like the server, only for staff who manage admissions.
    const clinical = hasPermission(currentRole(), 'manageAdmissions')
    return { id: row.id, patientName: patients().find(item => item.id === row.patientId)?.name ?? 'Patient name unavailable',
      admittedAt: row.admittedAt, dischargedAt: row.dischargedAt, wardName: row.wardName, bedLabel: row.bedLabel,
      responsiblePhysicianId: row.responsiblePhysicianId, responsiblePhysicianName: row.responsiblePhysicianName,
      ...(clinical ? { reason: row.reason, dischargeSummary: row.dischargeSummary } : {}) }
  }

  const service: AdmissionsService = {
    async list(signal) {
      authorize('viewAdmissions', signal)
      return [...admissions.values()].reverse().map(response)
    },
    async patients(query, signal) {
      authorizeAdmissionChange(signal)
      return patients().filter(item => query.mode === 'name' ? item.name.toLocaleLowerCase('tr-TR').includes(query.value.toLocaleLowerCase('tr-TR'))
        : item.nationalId === query.value).map(({ id, name }) => ({ id, name }))
    },
    async availableBeds(signal) {
      authorizeAdmissionChange(signal)
      return inventory.availableBeds()
    },
    async admit(patientId, bedId, signal, input) {
      authorizeAdmissionChange(signal)
      const plan = details(input)
      if (!patients().some(item => item.id === patientId)) throw new WorkflowError('Select a registered patient.')
      if (!inventory.availableBeds().some(bed => bed.id === bedId)) {
        throw new WorkflowError('That bed is no longer available. Choose another bed.', 'BED_NOT_AVAILABLE')
      }
      if ([...admissions.values()].some(item => item.patientId === patientId && !item.dischargedAt)) {
        throw new WorkflowError('This patient already has an active admission.', 'ADMISSION_STATE_CONFLICT')
      }
      const row = { id: 'demo-admission-' + crypto.randomUUID(), patientId, bedId, admittedAt: now().toISOString(),
        ...plan, ...inventory.occupy(bedId) }
      admissions.set(row.id, row)
      return response(row)
    },
    async discharge(id, signal, dischargeSummary) {
      authorizeAdmissionChange(signal)
      const previous = admissions.get(id)
      if (!previous || previous.dischargedAt) throw new WorkflowError('This admission is no longer active.', 'ADMISSION_STATE_CONFLICT')
      const summary = dischargeSummary?.trim()
      if (dischargeSummary !== undefined && !summary) throw new WorkflowError('Enter the discharge summary.')
      const row = { ...previous, dischargedAt: now().toISOString(), ...(summary ? { dischargeSummary: summary } : {}) }
      inventory.discharge(row.bedId)
      admissions.set(id, row)
      return response(row)
    },
    async physicians(signal) {
      authorizeAdmissionChange(signal)
      return demoPhysicians
    },
    async updateDetails(id, input, signal) {
      authorizeAdmissionChange(signal)
      const previous = admissions.get(id)
      if (!previous || previous.dischargedAt) throw new WorkflowError('This admission is no longer active.', 'ADMISSION_STATE_CONFLICT')
      if (!input) throw new WorkflowError('Enter the reason for the admission.')
      const row = { ...previous, ...details(input) }
      admissions.set(id, row)
      return response(row)
    },
  }
  return { service, occupancy: inventory.occupancy, inventory: inventory.service }
}
