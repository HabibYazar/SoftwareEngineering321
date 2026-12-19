import type { Permission } from '../auth/permissions.ts'
import { WorkflowError } from '../sprintWorkflows/http.ts'
import type { Ward } from '../sprintWorkflows/model.ts'
import { manualBedStatuses, type InventoryWard, type WardInventoryService } from './inventory.ts'

const seed: InventoryWard[] = [
  { id: 'demo-ward-1', name: 'Demo North Ward', active: true, beds: [
    { id: 'n1', label: 'N-01', status: 'OCCUPIED' }, { id: 'n2', label: 'N-02', status: 'AVAILABLE' },
  ] },
  { id: 'demo-ward-2', name: 'Demo South Ward', active: true, beds: [{ id: 's1', label: 'S-01', status: 'AVAILABLE' }] },
  { id: 'demo-ward-3', name: 'Demo Closed Ward', active: false, beds: [{ id: 'c1', label: 'C-01', status: 'AVAILABLE' }] },
]

export function createDemoWardInventory(authorize: (permission: Permission, signal: AbortSignal) => void) {
  const wards = structuredClone(seed)
  const admissionHistory = new Set(['n1'])
  const bedConflict = (message: string) => new WorkflowError(message, 'BED_STATUS_CONFLICT')
  function wardById(id: string) {
    const ward = wards.find(item => item.id === id)
    if (!ward) throw bedConflict('The ward is no longer available.')
    return ward
  }
  function bedById(id: string) {
    for (const ward of wards) {
      const bed = ward.beds.find(item => item.id === id)
      if (bed) return { ward, bed }
    }
    throw bedConflict('The bed is no longer available.')
  }

  const service: WardInventoryService = {
    async list(signal) { authorize('manageWardStatus', signal); return structuredClone(wards) },
    async cleaning(signal) {
      authorize('completeBedCleaning', signal)
      return wards.flatMap(ward => ward.beds.filter(bed => bed.status === 'CLEANING')
        .map(({ id, label }) => ({ id, label, wardName: ward.name })))
    },
    async saveWard({ id, name }, signal) {
      authorize('manageWardInventory', signal)
      const value = name.trim()
      if (!value || value.length > 120) throw new WorkflowError('Enter a ward name of 1–120 characters.')
      const ward = id ? wardById(id) : null
      if (wards.some(item => item.id !== id && item.name.toLowerCase() === value.toLowerCase())) {
        throw new WorkflowError('That ward name is already used.')
      }
      if (ward) ward.name = value
      else wards.push({ id: 'demo-ward-' + crypto.randomUUID(), name: value, active: true, beds: [] })
    },
    async setWardActive(id, active, signal) {
      authorize('manageWardInventory', signal)
      const ward = wardById(id)
      if (!active && ward.beds.some(bed => bed.status === 'OCCUPIED')) throw bedConflict('An occupied ward cannot be closed.')
      ward.active = active
    },
    async saveBed({ id, wardId, label }, signal) {
      authorize('manageWardInventory', signal)
      const name = label.trim()
      if (!name || name.length > 40) throw new WorkflowError('Enter a bed label of 1–40 characters.')
      const ward = wardById(wardId)
      const existing = id ? bedById(id) : null
      if (ward.beds.some(bed => bed.id !== id && bed.label.toLowerCase() === name.toLowerCase())) {
        throw new WorkflowError('This ward already has a bed with that label.')
      }
      if (!existing) {
        ward.beds.push({ id: 'demo-bed-' + crypto.randomUUID(), label: name, status: 'AVAILABLE' })
        return
      }
      if (existing.ward !== ward) {
        if (existing.bed.status === 'OCCUPIED') throw bedConflict('An occupied bed cannot be moved.')
        existing.ward.beds = existing.ward.beds.filter(bed => bed.id !== id)
        ward.beds.push(existing.bed)
      }
      existing.bed.label = name
    },
    async removeBed(id, signal) {
      authorize('manageWardInventory', signal)
      const { bed, ward } = bedById(id)
      if (bed.status === 'OCCUPIED') throw bedConflict('An occupied bed cannot be removed.')
      if (admissionHistory.has(id)) throw new WorkflowError('This bed has admission history and cannot be removed.', 'BED_HAS_HISTORY')
      ward.beds = ward.beds.filter(item => item.id !== id)
    },
    async setStatus(id, status, reason, signal) {
      authorize('manageWardStatus', signal)
      const { bed } = bedById(id)
      if (bed.status === 'OCCUPIED' || !manualBedStatuses.includes(status)) throw bedConflict('Only admissions and discharge change occupancy.')
      const description = reason.trim()
      if (status === 'OUT_OF_SERVICE' && (!description || description.length > 500)) {
        throw new WorkflowError('Enter an out-of-service reason of 1–500 characters.')
      }
      bed.status = status
      bed.reason = status === 'OUT_OF_SERVICE' ? description : undefined
    },
    async finishCleaning(id, signal) {
      authorize('completeBedCleaning', signal)
      const { bed } = bedById(id)
      if (bed.status !== 'CLEANING') throw bedConflict('This bed is no longer waiting for cleaning.')
      bed.status = 'AVAILABLE'
    },
  }

  return {
    service,
    occupancy(): Ward[] {
      return wards.filter(ward => ward.active).map(ward => ({ id: ward.id, name: ward.name,
        beds: ward.beds.map(bed => ({ ...bed, occupied: bed.status === 'OCCUPIED' })),
      }))
    },
    availableBeds() {
      return wards.filter(ward => ward.active).flatMap(ward => ward.beds.filter(bed => bed.status === 'AVAILABLE')
        .map(bed => ({ id: bed.id, name: bed.label, wardId: ward.id, wardName: ward.name })))
    },
    occupy(id: string) {
      const entry = wards.flatMap(ward => ward.beds.map(bed => ({ ward, bed })))
        .find(({ bed, ward }) => bed.id === id && ward.active && bed.status === 'AVAILABLE')
      if (!entry) throw new WorkflowError('That bed is no longer available. Choose another bed.', 'BED_NOT_AVAILABLE')
      entry.bed.status = 'OCCUPIED'
      admissionHistory.add(id)
      return { wardName: entry.ward.name, bedLabel: entry.bed.label }
    },
    discharge(id: string) {
      const { bed } = bedById(id)
      if (bed.status !== 'OCCUPIED') throw bedConflict('The admission no longer occupies that bed.')
      bed.status = 'CLEANING'
    },
  }
}
