export const bedStatusLabels = {
  AVAILABLE: 'Available|bed', OCCUPIED: 'Occupied', CLEANING: 'Cleaning', OUT_OF_SERVICE: 'Maintenance',
} as const
export type BedStatus = keyof typeof bedStatusLabels
export type ManualBedStatus = Exclude<BedStatus, 'OCCUPIED'>
export const manualBedStatuses: ManualBedStatus[] = ['AVAILABLE', 'CLEANING', 'OUT_OF_SERVICE']

export interface InventoryBed { id: string; label: string; status: BedStatus; reason?: string; version?: number; room?: string }
export interface InventoryWard { id: string; name: string; active: boolean; departmentId?: string; department?: string; beds: InventoryBed[] }
export interface CleaningBed { id: string; label: string; wardName: string; waitingSince?: string }

export interface WardInventoryService {
  list(signal: AbortSignal): Promise<InventoryWard[]>
  cleaning(signal: AbortSignal): Promise<CleaningBed[]>
  saveWard(input: { id?: string; name: string; active?: boolean }, signal: AbortSignal): Promise<void>
  setWardActive(id: string, active: boolean, signal: AbortSignal, name?: string): Promise<void>
  saveBed(input: { id?: string; wardId: string; label: string; version?: number }, signal: AbortSignal): Promise<void>
  removeBed(id: string, signal: AbortSignal): Promise<void>
  setStatus(id: string, status: ManualBedStatus, reason: string, signal: AbortSignal): Promise<void>
  finishCleaning(id: string, signal: AbortSignal): Promise<void>
}
