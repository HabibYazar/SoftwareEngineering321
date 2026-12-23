import { lower, t } from '../i18n/language.ts'
import { bounds, center, centroid, contains, outline, polygonProblem, polygonProblemText, round2, scalePoints, translatePoints, type Box } from './geometry.ts'
import { categoryLabel, elementLabels, type ElementType, type MapElement, type MapElementInput, type Point } from './model.ts'

// Yerleşim düzenleyicinin saf hesapları. Dikdörtgen, elips ve yatak konumları tam ızgara birimidir; çokgen köşeleri
// iki ondalığa kadar serbesttir. Son denetim yine sunucudadır (FacilityMapLayout).
export type { Box } from './geometry.ts'
export interface Grid { width: number; height: number }
export interface Layout { grid: Grid; elements: MapElementInput[] }

/** Sunucudaki FacilityMapLayout sınırlarıyla aynıdır. */
export const gridLimits = { width: { min: 20, max: 200 }, height: { min: 12, max: 150 } }
export const minimumSize = 2
export const maxElements = 1000
export const bedSize = { width: 3, height: 4 }

const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value))

/** Sunucunun okurken bağlı servis veya bölüm adından türettiği etiket taslağa geçmez; ad değişirse bölge de güncel kalır. */
export function toDraft(elements: MapElement[]): MapElementInput[] {
  return elements.map(({ id, type, shape, label, category, color, wardId, wardName, departmentId, departmentName, bedId, x, y, width, height, points, rotation }) => {
    const derived = type === 'ZONE' && label && (label === wardName || label === departmentName)
    return {
      id, type, shape, x, y, width, height,
      ...(label && !derived && type !== 'BED' ? { label } : {}), ...(category ? { category } : {}), ...(color ? { color } : {}),
      ...(wardId && type !== 'SPACE' ? { wardId } : {}), ...(bedId ? { bedId } : {}),
      ...(departmentId && type === 'ZONE' ? { departmentId } : {}),
      ...(points ? { points } : {}), ...(type === 'BED' && rotation ? { rotation } : {}),
    }
  })
}

export const isInside = (outer: MapElementInput, inner: Box) => contains(outer, center(inner))

export function roomOf(elements: MapElementInput[], bed: Box) {
  return elements.filter(element => element.type === 'ROOM' && isInside(element, bed)).pop()
}

/** Bölgenin kapsadığı odalar: odanın alan merkezi bölgenin içindeyse. Bölge odaları değiştirmez. */
export function roomsInZone<T extends MapElementInput>(elements: T[], zone: MapElementInput): T[] {
  return elements.filter(element => element.type === 'ROOM' && contains(zone, element.shape === 'POLYGON' && element.points ? centroid(element.points) : center(element)))
}

/** Taşınan öğeyle birlikte gidenler: oda içindeki yataklarını götürür; bölge mantıksaldır, hiçbir şeyi taşımaz. */
export function carriedBy(elements: MapElementInput[], ids: Iterable<string>): Set<string> {
  const group = new Set(ids)
  for (const id of [...group]) {
    const moved = elements.find(element => element.id === id)
    if (moved?.type === 'ROOM') elements.filter(element => element.type === 'BED' && isInside(moved, element)).forEach(element => group.add(element.id))
  }
  return group
}

const shiftElement = (element: MapElementInput, dx: number, dy: number): MapElementInput => ({
  ...element, x: element.x + dx, y: element.y + dy, ...(element.points ? { points: translatePoints(element.points, dx, dy) } : {}),
})

/** Öğeleri tam birim kaydırır; grup bir bütün olarak ızgarada durur, içindekiler birbirine göre kaymaz. */
export function moveElements({ grid, elements }: Layout, ids: Iterable<string>, dx: number, dy: number): MapElementInput[] {
  const group = carriedBy(elements, ids)
  const members = elements.filter(element => group.has(element.id))
  if (!members.length) return elements
  const extent = members.map(element => element.points ? { ...element, ...pointExtent(element.points) } : element)
  const left = clamp(Math.round(dx), -Math.min(...extent.map(item => item.x)), grid.width - Math.max(...extent.map(item => item.x + item.width)))
  const top = clamp(Math.round(dy), -Math.min(...extent.map(item => item.y)), grid.height - Math.max(...extent.map(item => item.y + item.height)))
  return left || top ? elements.map(element => group.has(element.id) ? shiftElement(element, left, top) : element) : elements
}
export const moveElement = (layout: Layout, id: string, dx: number, dy: number) => moveElements(layout, [id], dx, dy)

const pointExtent = (points: Point[]) => {
  const xs = points.map(point => point.x), ys = points.map(point => point.y)
  return { x: Math.min(...xs), y: Math.min(...ys), width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) }
}

export type Handle = 'nw' | 'ne' | 'sw' | 'se'
/** Sürüklenen köşe imlecin ızgara noktasına gelir, karşı köşe yerinde kalır. */
export function resizeBox(box: Box, handle: Handle, x: number, y: number, grid: Grid): Box {
  const right = box.x + box.width
  const bottom = box.y + box.height
  const west = handle === 'nw' || handle === 'sw'
  const north = handle === 'nw' || handle === 'ne'
  const left = west ? clamp(x, 0, right - minimumSize) : box.x
  const top = north ? clamp(y, 0, bottom - minimumSize) : box.y
  return { x: left, y: top,
    width: west ? right - left : clamp(x, left + minimumSize, grid.width) - left,
    height: north ? bottom - top : clamp(y, top + minimumSize, grid.height) - top }
}

/** Dikdörtgen veya elips kutuyla, çokgen köşeleri kutuyla orantılı ölçeklenerek boyutlanır. */
export function resizeElement(element: MapElementInput, handle: Handle, x: number, y: number, grid: Grid): MapElementInput {
  const box = resizeBox(element, handle, Math.round(x), Math.round(y), grid)
  if (element.shape !== 'POLYGON' || !element.points) return { ...element, ...box }
  const points = scalePoints(element.points, element, box)
  return { ...element, ...bounds(points), points }
}

/** Boyut ve konum ızgara içinde tutulur (özellik panelindeki sayı girişleri). */
export function fitBox(box: Box, grid: Grid): Box {
  const width = clamp(Math.round(box.width) || minimumSize, minimumSize, grid.width)
  const height = clamp(Math.round(box.height) || minimumSize, minimumSize, grid.height)
  return { width, height, x: clamp(Math.round(box.x) || 0, 0, grid.width - width), y: clamp(Math.round(box.y) || 0, 0, grid.height - height) }
}

export function boxBetween(start: Point, end: Point, grid: Grid): Box {
  const x = clamp(Math.round(Math.min(start.x, end.x)), 0, grid.width)
  const y = clamp(Math.round(Math.min(start.y, end.y)), 0, grid.height)
  return { x, y, width: clamp(Math.round(Math.max(start.x, end.x)), 0, grid.width) - x, height: clamp(Math.round(Math.max(start.y, end.y)), 0, grid.height) - y }
}

/** Çokgen öğenin köşeleri değişir; sınırlayıcı kutu köşelerden yeniden hesaplanır. */
export function withPoints(element: MapElementInput, points: Point[]): MapElementInput {
  const rounded = points.map(point => ({ x: round2(point.x), y: round2(point.y) }))
  return { ...element, shape: 'POLYGON', points: rounded, ...bounds(rounded) }
}

/** Dikdörtgen veya elipsi köşeleri düzenlenebilir çokgene çevirir. */
export const toPolygon = (element: MapElementInput) => withPoints(element, outline(element))

const overlaps = (a: Box, b: Box) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
const cornersInside = (element: MapElementInput, box: Box) => [
  { x: box.x, y: box.y }, { x: box.x + box.width, y: box.y }, { x: box.x, y: box.y + box.height }, { x: box.x + box.width, y: box.y + box.height },
].every(point => contains(element, point))

/** Odadaki ilk boş yer (yatak tamamen odanın içinde ve başka yatakla çakışmıyor); yoksa null. */
export function freeBedSpot(elements: MapElementInput[], room: MapElementInput): Box | null {
  const beds = elements.filter(element => element.type === 'BED')
  const { width, height } = bedSize
  for (let y = Math.ceil(room.y) + 1; y + height <= room.y + room.height; y++) {
    for (let x = Math.ceil(room.x) + 1; x + width <= room.x + room.width; x++) {
      const spot = { x, y, width, height }
      if (cornersInside(room, spot) && !beds.some(bed => overlaps(bed, spot))) return spot
    }
  }
  return null
}

export function bedBoxAt(point: Point, grid: Grid): Box {
  return fitBox({ x: point.x - bedSize.width / 2, y: point.y - bedSize.height / 2, ...bedSize }, grid)
}

/** Yeni odanın servisi, içine çizildiği servis bölgesinden gelir. */
export const wardAt = (elements: MapElementInput[], point: Point) =>
  elements.filter(element => element.type === 'ZONE' && element.wardId && contains(element, point)).pop()?.wardId

/** randomUUID yalnızca güvenli bağlamda vardır; yerel ağdan http ile açılan kurulumda da kimlik üretilebilmelidir. */
export function newElementId() {
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = bytes[6] & 0x0f | 0x40
  bytes[8] = bytes[8] & 0x3f | 0x80
  const hex = [...bytes].map(byte => byte.toString(16).padStart(2, '0')).join('')
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-')
}

/** Çizim sırası: bölgeler altta, sonra alanlar ve odalar, yatak her zaman en üstte. Bölge düzenlenirken bölgeler üste çıkar. */
const order: Record<ElementType, number> = { ZONE: 0, SPACE: 1, ROOM: 2, BED: 3 }
export function inDrawingOrder<T extends { type: ElementType }>(elements: T[], zonesOnTop = false): T[] {
  const rank = (type: ElementType) => zonesOnTop && type === 'ZONE' ? 4 : order[type]
  return [...elements].sort((a, b) => rank(a.type) - rank(b.type))
}

export interface LayoutProblem { id: string; message: string }
export function layoutProblems({ elements }: Layout, names: { ward: (id: string) => string; bed: (id: string) => string }): LayoutProblem[] {
  const problems: LayoutProblem[] = []
  const numbers = new Map<string, string>()
  const placedBeds = new Set<string>()
  for (const element of elements) {
    const label = element.label?.trim() ?? ''
    const kind = lower(categoryLabel(element.type, element.category) ?? t(elementLabels[element.type]))
    if (element.shape === 'POLYGON') {
      const problem = polygonProblem(element.points ?? [])
      if (problem) problems.push({ id: element.id, message: `${label || t(elementLabels[element.type])}: ${t(polygonProblemText[problem])}` })
    }
    if (element.type === 'ZONE') {
      if (!element.category) problems.push({ id: element.id, message: t('Choose the category of this zone.') })
      if (element.category === 'WARD' && !element.wardId) problems.push({ id: element.id, message: t('Choose the ward of the {0} zone.', label || t('ward')) })
      if (element.category === 'DEPARTMENT' && !element.departmentId) problems.push({ id: element.id, message: t('Choose the department of the {0} zone.', label || t('department')) })
      if (!label && !element.wardId && !element.departmentId && element.category !== 'WARD' && element.category !== 'DEPARTMENT') {
        problems.push({ id: element.id, message: t('Enter a name for the {0} zone.', kind) })
      }
    }
    if (element.type === 'SPACE' && !element.category) problems.push({ id: element.id, message: t('Choose what kind of space this is.') })
    if (element.type === 'ROOM') {
      if (!label) problems.push({ id: element.id, message: t('Enter a room number.') })
      if (!element.wardId) problems.push({ id: element.id, message: t('Choose the ward of room {0}.', label || t('without a number')) })
      const key = label.toLowerCase()
      if (label && numbers.has(key)) problems.push({ id: element.id, message: t('Room number {0} is used twice on this floor.', label) })
      numbers.set(key, element.id)
    }
    if (element.type === 'BED') {
      const room = roomOf(elements, element)
      const name = names.bed(element.bedId!)
      if (placedBeds.has(element.bedId!)) problems.push({ id: element.id, message: t('Bed {0} is on the map twice.', name) })
      placedBeds.add(element.bedId!)
      if (!room) problems.push({ id: element.id, message: t('Bed {0} must stand inside a room.', name) })
      else if (room.wardId && element.wardId && room.wardId !== element.wardId) problems.push({ id: element.id,
        message: t('Bed {0} belongs to {1}, but room {2} belongs to {3}.', name, names.ward(element.wardId), room.label ?? '', names.ward(room.wardId)) })
    }
  }
  if (elements.length > maxElements) problems.push({ id: '', message: t('A floor can hold at most {0} elements.', maxElements) })
  return problems
}

export interface History<T> { past: T[]; present: T; future: T[] }
export const startHistory = <T,>(present: T): History<T> => ({ past: [], present, future: [] })
const historyLimit = 150
export function commit<T>({ past, present }: History<T>, next: T): History<T> {
  return next === present ? { past, present, future: [] } : { past: [...past, present].slice(-historyLimit), present: next, future: [] }
}
export function undo<T>(history: History<T>): History<T> {
  const { past, present, future } = history
  return past.length ? { past: past.slice(0, -1), present: past[past.length - 1], future: [present, ...future] } : history
}
export function redo<T>(history: History<T>): History<T> {
  const { past, present, future } = history
  return future.length ? { past: [...past, present], present: future[0], future: future.slice(1) } : history
}
