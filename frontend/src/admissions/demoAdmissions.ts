import { hasPermission, type Permission } from '../auth/permissions.ts'
import type { Role } from '../auth/types.ts'
import { WorkflowError } from '../sprintWorkflows/http.ts'
import type { Ward } from '../sprintWorkflows/model.ts'
import type { Admission, AdmissionsService } from './model.ts'

const wards = [
  { id: 'demo-ward-1', name: 'Demo North Ward', active: true, beds: [{ id: 'n1', label: 'N-01' }, { id: 'n2', label: 'N-02' }] },
  { id: 'demo-ward-2', name: 'Demo South Ward', active: true, beds: [{ id: 's1', label: 'S-01' }] },
  { id: 'demo-ward-3', name: 'Demo Closed Ward', active: false, beds: [{ id: 'c1', label: 'C-01' }] },
]
const beds = wards.filter(ward => ward.active).flatMap(ward => ward.beds.map(bed => ({
  ...bed, wardName: ward.name,
})))
type DemoAdmission = Omit<Admission, 'patientName' | 'wardName' | 'bedLabel'> & { patientId: string; bedId: string }

export function createDemoAdmissions(currentRole: () => Role | null, now: () => Date,
  patients: () => { id: string; name: string; nationalId: string }[], seededPatientId: string) {
  const admissions = new Map<string, DemoAdmission>([['demo-admission-1', {
    id: 'demo-admission-1', patientId: seededPatientId, bedId: 'n1', admittedAt: now().toISOString(),
  }]])
  const available = (id: string) => ![...admissions.values()].some(item => item.bedId === id && !item.dischargedAt)

  function authorize(permission: Permission, signal: AbortSignal) {
    signal.throwIfAborted()
    if (!hasPermission(currentRole(), permission)) throw new WorkflowError('You do not have permission for this demo operation.', '403')
  }

  function response(row: DemoAdmission): Admission {
    const bed = beds.find(item => item.id === row.bedId)!
    return { id: row.id, patientName: patients().find(item => item.id === row.patientId)?.name ?? 'Patient name unavailable',
      admittedAt: row.admittedAt, dischargedAt: row.dischargedAt, wardName: bed.wardName, bedLabel: bed.label }
  }

  const service: AdmissionsService = {
    async list(signal) {
      authorize('viewAdmissions', signal)
      return [...admissions.values()].reverse().map(response)
    },
    async patients(query, signal) {
      authorize('manageAdmissions', signal)
      return patients().filter(item => query.mode === 'name' ? item.name.toLocaleLowerCase('tr-TR').includes(query.value.toLocaleLowerCase('tr-TR'))
        : item.nationalId === query.value).map(({ id, name }) => ({ id, name }))
    },
    async availableBeds(signal) {
      authorize('manageAdmissions', signal)
      return beds.filter(bed => available(bed.id)).map(bed => ({ id: bed.id, name: bed.wardName + ' · ' + bed.label }))
    },
    async admit(patientId, bedId, signal) {
      authorize('manageAdmissions', signal)
      if (!patients().some(item => item.id === patientId)) throw new WorkflowError('Select a registered patient.')
      if (!beds.some(item => item.id === bedId) || !available(bedId)) {
        throw new WorkflowError('That bed is no longer available. Choose another bed.', 'BED_NOT_AVAILABLE')
      }
      if ([...admissions.values()].some(item => item.patientId === patientId && !item.dischargedAt)) {
        throw new WorkflowError('This patient already has an active admission.', 'ADMISSION_STATE_CONFLICT')
      }
      const row = { id: 'demo-admission-' + crypto.randomUUID(), patientId, bedId, admittedAt: now().toISOString() }
      admissions.set(row.id, row)
      return response(row)
    },
    async discharge(id, signal) {
      authorize('manageAdmissions', signal)
      const previous = admissions.get(id)
      if (!previous || previous.dischargedAt) throw new WorkflowError('This admission is no longer active.', 'ADMISSION_STATE_CONFLICT')
      const row = { ...previous, dischargedAt: now().toISOString() }
      admissions.set(id, row)
      return response(row)
    },
  }
  function occupancy(): Ward[] {
    return wards.filter(ward => ward.active).map(ward => ({ id: ward.id, name: ward.name,
      beds: ward.beds.map(bed => ({ ...bed, occupied: !available(bed.id) })),
    }))
  }
  return { service, occupancy }
}
