import { t } from '../i18n/language.ts'
import type { BedCounts } from '../analytics/model.ts'
import type { BedStatus } from '../wards/inventory.ts'

// Haritanın dört kavramı: mantıksal bölge (ZONE), fiziksel hasta odası (ROOM), servise ait olmayan fiziksel alan
// (SPACE) ve veritabanındaki bir yatak (BED). Bölge bir odanın duvarı değildir; birden çok odayı kapsayabilir.
export const elementTypes = ['ZONE', 'ROOM', 'SPACE', 'BED'] as const
export type ElementType = typeof elementTypes[number]
export type Shape = 'RECTANGLE' | 'ELLIPSE' | 'POLYGON'
export const elementLabels: Record<ElementType, string> = { ZONE: 'Zone', ROOM: 'Room', SPACE: 'Space', BED: 'Bed' }

export const zoneCategories = ['WARD', 'DEPARTMENT', 'CORRIDOR', 'WAITING', 'STORAGE', 'RESTRICTED', 'CLINICAL', 'OTHER'] as const
export type ZoneCategory = typeof zoneCategories[number]
export const zoneCategoryLabels: Record<ZoneCategory, string> = {
  WARD: 'Ward', DEPARTMENT: 'Department', CORRIDOR: 'Corridor', WAITING: 'Waiting area', STORAGE: 'Storage',
  RESTRICTED: 'Restricted', CLINICAL: 'Clinical', OTHER: 'Other',
}
/** Bölgenin varsayılan rengi; yönetici her bölgeye kendi rengini verebilir. */
export const zoneColors: Record<ZoneCategory, string> = {
  WARD: '#2f6fde', DEPARTMENT: '#7a4fd6', CORRIDOR: '#6b7a8f', WAITING: '#1f9d8b', STORAGE: '#b7791f',
  RESTRICTED: '#d64545', CLINICAL: '#2b9a4a', OTHER: '#8a6d3b',
}
export const spaceCategories = ['CORRIDOR', 'WAITING', 'STORAGE', 'UTILITY', 'STAIRS', 'ELEVATOR', 'OFFICE', 'RESTROOM', 'OTHER'] as const
export type SpaceCategory = typeof spaceCategories[number]
export const spaceCategoryLabels: Record<SpaceCategory, string> = {
  CORRIDOR: 'Corridor', WAITING: 'Waiting area', STORAGE: 'Storage', UTILITY: 'Utility', STAIRS: 'Stairs', ELEVATOR: 'Lift',
  OFFICE: 'Office / desk', RESTROOM: 'Restroom', OTHER: 'Other',
}
export const categoryLabel = (type: ElementType, category?: string) => !category ? undefined
  : type === 'ZONE' ? t(zoneCategoryLabels[category as ZoneCategory]) : type === 'SPACE' ? t(spaceCategoryLabels[category as SpaceCategory]) : undefined

export interface Point { x: number; y: number }
export interface Building { id: string; name: string; sortOrder: number; floorCount: number; version: number }
export interface Floor {
  id: string; buildingId: string; building: string; name: string; level: number; gridWidth: number; gridHeight: number
  elementCount: number; version: number; updatedAt?: string
}
export interface MapElement {
  id: string; type: ElementType; shape: Shape; label?: string; category?: string; color?: string
  wardId?: string; wardName?: string; departmentId?: string; departmentName?: string; roomId?: string; bedId?: string
  x: number; y: number; width: number; height: number; points?: Point[]; rotation?: number
  bed?: { status?: BedStatus; statusReason?: string; statusChangedAt?: string }
  beds?: BedCounts
}
export interface FacilityMap { floor: Floor; elements: MapElement[] }
export interface MapElementInput {
  id: string; type: ElementType; shape: Shape; label?: string; category?: string; color?: string
  wardId?: string; departmentId?: string; bedId?: string
  x: number; y: number; width: number; height: number; points?: Point[]; rotation?: number
}
export interface BedDetails {
  id: string; label: string; wardId: string; wardName: string; department?: string; roomId?: string; roomNumber?: string
  floorName?: string; building?: string; status: BedStatus; statusReason?: string; statusChangedAt: string
  lastCleanedAt?: string; lastMaintenanceAt?: string; version: number; admissionVisible: boolean
  admission?: { id: string; patientId: string; patientName: string; admittedAt: string }
}
export type FloorInput = { buildingId: string; name: string; level: number }
export interface FacilityService {
  buildings(signal: AbortSignal): Promise<Building[]>
  floors(signal: AbortSignal): Promise<Floor[]>
  map(floorId: string, signal: AbortSignal): Promise<FacilityMap>
  bed(bedId: string, signal: AbortSignal): Promise<BedDetails>
  /** Harita düzenleyicideki bölüm seçimi; etkin bölümlerin tamamı. */
  departments(signal: AbortSignal): Promise<{ id: string; name: string }[]>
  createBuilding(name: string, signal: AbortSignal): Promise<Building>
  renameBuilding(building: Pick<Building, 'id' | 'name' | 'version'>, signal: AbortSignal): Promise<Building>
  reorderBuildings(ids: string[], signal: AbortSignal): Promise<Building[]>
  deleteBuilding(id: string, signal: AbortSignal): Promise<void>
  createFloor(input: FloorInput, signal: AbortSignal): Promise<Floor>
  updateFloor(floor: FloorInput & Pick<Floor, 'id' | 'version'>, signal: AbortSignal): Promise<Floor>
  duplicateFloor(sourceId: string, input: FloorInput, signal: AbortSignal): Promise<FacilityMap>
  deleteFloor(id: string, signal: AbortSignal): Promise<void>
  save(floor: Floor, elements: MapElementInput[], signal: AbortSignal): Promise<FacilityMap>
  assignDepartment(wardId: string, departmentId: string | null, signal: AbortSignal): Promise<void>
}

export const floorTitle = (floor: { building: string | null; name: string | null }) => [floor.building, floor.name].filter(Boolean).join(' · ')
