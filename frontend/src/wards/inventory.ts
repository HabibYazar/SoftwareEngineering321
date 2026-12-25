export const bedStatusLabels = {
  AVAILABLE: 'Available|bed', OCCUPIED: 'Occupied', CLEANING: 'Cleaning', OUT_OF_SERVICE: 'Out of Service',
} as const
export type BedStatus = keyof typeof bedStatusLabels
export type ManualBedStatus = Exclude<BedStatus, 'OCCUPIED'>
export const manualBedStatuses: ManualBedStatus[] = ['AVAILABLE', 'CLEANING', 'OUT_OF_SERVICE']

export interface InventoryBed { id: string; label: string; status: BedStatus; reason?: string; version?: number; room?: string }
export interface InventoryWard { id: string; name: string; active: boolean; departmentId?: string; department?: string; beds: InventoryBed[] }
export interface CleaningBed { id: string; label: string; wardName: string; waitingSince?: string }
/** US-24 (#361): who repairs an out-of-service bed and by when (both optional). */
export interface MaintenancePlan { responsibleId?: string; dueOn?: string }
export interface MaintenanceBed extends MaintenancePlan {
  id: string; label: string; wardName: string; reason?: string; since?: string
  responsibleName?: string; responsibleRole?: string; overdue: boolean
}
export interface MaintenanceStaff { id: string; displayName: string; role: string }

export interface WardInventoryService {
  list(signal: AbortSignal): Promise<InventoryWard[]>
  cleaning(signal: AbortSignal): Promise<CleaningBed[]>
  saveWard(input: { id?: string; name: string; active?: boolean }, signal: AbortSignal): Promise<void>
  setWardActive(id: string, active: boolean, signal: AbortSignal, name?: string): Promise<void>
  saveBed(input: { id?: string; wardId: string; label: string; version?: number }, signal: AbortSignal): Promise<void>
  removeBed(id: string, signal: AbortSignal): Promise<void>
  setStatus(id: string, status: ManualBedStatus, reason: string, signal: AbortSignal, plan?: MaintenancePlan): Promise<void>
  finishCleaning(id: string, signal: AbortSignal): Promise<void>
  /** #361: out-of-service beds with their plan, the earliest date first. */
  maintenance?(signal: AbortSignal): Promise<MaintenanceBed[]>
  /** #361: staff members who can be made responsible for a repair. */
  maintenanceStaff?(signal: AbortSignal): Promise<MaintenanceStaff[]>
}
