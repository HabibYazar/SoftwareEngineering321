import { hasPermission, type Permission } from '../auth/permissions.ts'
import type { Role } from '../auth/types.ts'
import { WorkflowError } from '../sprintWorkflows/http.ts'
import { createDemoWardInventory } from '../wards/demoWardInventory.ts'
import type { Admission, AdmissionsService } from './model.ts'

type DemoAdmission = Omit<Admission, 'patientName'> & { patientId: string; bedId: string }

export function createDemoAdmissions(currentRole: () => Role | null, now: () => Date,
  patients: () => { id: string; name: string; nationalId: string }[], seededPatientId: string) {
  const admissions = new Map<string, DemoAdmission>([['demo-admission-1', {
    id: 'demo-admission-1', patientId: seededPatientId, bedId: 'n1', wardName: 'Demo North Ward',
    bedLabel: 'N-01', admittedAt: now().toISOString(),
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
    return { id: row.id, patientName: patients().find(item => item.id === row.patientId)?.name ?? 'Patient name unavailable',
      admittedAt: row.admittedAt, dischargedAt: row.dischargedAt, wardName: row.wardName, bedLabel: row.bedLabel }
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
    async admit(patientId, bedId, signal) {
      authorizeAdmissionChange(signal)
      if (!patients().some(item => item.id === patientId)) throw new WorkflowError('Select a registered patient.')
      if (!inventory.availableBeds().some(bed => bed.id === bedId)) {
        throw new WorkflowError('That bed is no longer available. Choose another bed.', 'BED_NOT_AVAILABLE')
      }
      if ([...admissions.values()].some(item => item.patientId === patientId && !item.dischargedAt)) {
        throw new WorkflowError('This patient already has an active admission.', 'ADMISSION_STATE_CONFLICT')
      }
      const row = { id: 'demo-admission-' + crypto.randomUUID(), patientId, bedId, admittedAt: now().toISOString(),
        ...inventory.occupy(bedId) }
      admissions.set(row.id, row)
      return response(row)
    },
    async discharge(id, signal) {
      authorizeAdmissionChange(signal)
      const previous = admissions.get(id)
      if (!previous || previous.dischargedAt) throw new WorkflowError('This admission is no longer active.', 'ADMISSION_STATE_CONFLICT')
      const row = { ...previous, dischargedAt: now().toISOString() }
      inventory.discharge(row.bedId)
      admissions.set(id, row)
      return response(row)
    },
  }
  return { service, occupancy: inventory.occupancy, inventory: inventory.service }
}
