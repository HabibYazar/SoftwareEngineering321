import type { Point, Shape } from './model.ts'

// Haritanın saf geometri hesapları. Birim ızgara birimidir; sunucudaki MapGeometry ile aynı kuralları uygular.
export interface Box { x: number; y: number; width: number; height: number }
export interface Outlined extends Box { shape: Shape; points?: Point[] }

const epsilon = 1e-9
export const minimumArea = 0.5
export const maximumPoints = 200
export const round2 = (value: number) => Math.round(value * 100) / 100

export function polygonArea(points: Point[]): number {
  let sum = 0
  points.forEach((a, index) => {
    const b = points[(index + 1) % points.length]
    sum += a.x * b.y - b.x * a.y
  })
  return Math.abs(sum) / 2
}

const cross = (a: Point, b: Point, c: Point) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)
const within = (a: Point, b: Point, c: Point) => Math.min(a.x, b.x) - epsilon <= c.x && c.x <= Math.max(a.x, b.x) + epsilon
  && Math.min(a.y, b.y) - epsilon <= c.y && c.y <= Math.max(a.y, b.y) + epsilon
const same = (a: Point, b: Point) => Math.abs(a.x - b.x) < epsilon && Math.abs(a.y - b.y) < epsilon

export function segmentsIntersect(a: Point, b: Point, c: Point, d: Point): boolean {
  const d1 = cross(c, d, a), d2 = cross(c, d, b), d3 = cross(a, b, c), d4 = cross(a, b, d)
  if (((d1 > epsilon && d2 < -epsilon) || (d1 < -epsilon && d2 > epsilon)) && ((d3 > epsilon && d4 < -epsilon) || (d3 < -epsilon && d4 > epsilon))) return true
  return Math.abs(d1) < epsilon && within(c, d, a) || Math.abs(d2) < epsilon && within(c, d, b)
    || Math.abs(d3) < epsilon && within(a, b, c) || Math.abs(d4) < epsilon && within(a, b, d)
}

/** Ardışık olmayan kenarlar kesişmiyor ve köşe tekrarlanmıyorsa çokgen basittir. */
export function isSimple(points: Point[]): boolean {
  const count = points.length
  for (let i = 0; i < count; i++) {
    const a = points[i], b = points[(i + 1) % count]
    if (same(a, b)) return false
    for (let j = i + 1; j < count; j++) {
      if (j === i + 1 || (i === 0 && j === count - 1)) continue
      if (segmentsIntersect(a, b, points[j], points[(j + 1) % count])) return false
    }
  }
  return true
}

export type PolygonProblem = 'few' | 'many' | 'small' | 'crossing' | null
export function polygonProblem(points: Point[]): PolygonProblem {
  if (points.length < 3) return 'few'
  if (points.length > maximumPoints) return 'many'
  if (polygonArea(points) < minimumArea) return 'small'
  return isSimple(points) ? null : 'crossing'
}
export const polygonProblemText: Record<Exclude<PolygonProblem, null>, string> = {
  few: 'A boundary needs at least three points.', many: `A boundary can have at most ${maximumPoints} points.`,
  small: 'The boundary is too small.', crossing: 'The boundary must not cross itself.',
}

/** Köşelerin sınırlayıcı kutusu; sunucuyla aynı biçimde tam birime yuvarlanır. */
export function bounds(points: Point[]): Box {
  const xs = points.map(point => point.x), ys = points.map(point => point.y)
  const x = Math.floor(Math.min(...xs) + epsilon), y = Math.floor(Math.min(...ys) + epsilon)
  return { x, y, width: Math.max(1, Math.ceil(Math.max(...xs) - epsilon) - x), height: Math.max(1, Math.ceil(Math.max(...ys) - epsilon) - y) }
}

export const rectanglePoints = ({ x, y, width, height }: Box): Point[] =>
  [{ x, y }, { x: x + width, y }, { x: x + width, y: y + height }, { x, y: y + height }]

/** Şeklin dış hattı; elips 24 köşeyle yaklaşık çizilir (çokgene dönüştürme). */
export function outline(element: Outlined): Point[] {
  if (element.shape === 'POLYGON' && element.points) return element.points
  if (element.shape === 'ELLIPSE') {
    const cx = element.x + element.width / 2, cy = element.y + element.height / 2
    return Array.from({ length: 24 }, (_, index) => {
      const angle = index / 24 * Math.PI * 2
      return { x: round2(cx + Math.cos(angle) * element.width / 2), y: round2(cy + Math.sin(angle) * element.height / 2) }
    })
  }
  return rectanglePoints(element)
}

export function polygonContains(points: Point[], point: Point): boolean {
  for (let i = 0; i < points.length; i++) {
    const a = points[i], b = points[(i + 1) % points.length]
    if (Math.abs(cross(a, b, point)) < epsilon && within(a, b, point)) return true
  }
  let inside = false
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const a = points[i], b = points[j]
    if ((a.y > point.y) !== (b.y > point.y) && point.x < (b.x - a.x) * (point.y - a.y) / (b.y - a.y) + a.x) inside = !inside
  }
  return inside
}

export function contains(element: Outlined, point: Point): boolean {
  if (element.shape === 'POLYGON' && element.points) return polygonContains(element.points, point)
  if (element.shape === 'ELLIPSE') {
    const dx = (point.x - element.x - element.width / 2) / (element.width / 2)
    const dy = (point.y - element.y - element.height / 2) / (element.height / 2)
    return dx * dx + dy * dy <= 1 + epsilon
  }
  return point.x >= element.x && point.x <= element.x + element.width && point.y >= element.y && point.y <= element.y + element.height
}

export const center = (box: Box): Point => ({ x: box.x + box.width / 2, y: box.y + box.height / 2 })

/** Alan merkezi (etiket konumu); çok dar çokgende kutu merkezine düşer. */
export function centroid(points: Point[]): Point {
  let area = 0, cx = 0, cy = 0
  points.forEach((a, index) => {
    const b = points[(index + 1) % points.length]
    const f = a.x * b.y - b.x * a.y
    area += f; cx += (a.x + b.x) * f; cy += (a.y + b.y) * f
  })
  if (Math.abs(area) < epsilon) return center(bounds(points))
  return { x: cx / (3 * area), y: cy / (3 * area) }
}

export const translatePoints = (points: Point[], dx: number, dy: number) => points.map(point => ({ x: round2(point.x + dx), y: round2(point.y + dy) }))

/** Köşeleri bir kutudan diğerine ölçekler (çokgeni köşe tutamaçlarıyla boyutlandırma). */
export function scalePoints(points: Point[], from: Box, to: Box): Point[] {
  const sx = from.width ? to.width / from.width : 1, sy = from.height ? to.height / from.height : 1
  return points.map(point => ({ x: round2(to.x + (point.x - from.x) * sx), y: round2(to.y + (point.y - from.y) * sy) }))
}

/** Noktaya en yakın kenar ve kenar üzerindeki izdüşümü (köşe ekleme). */
export function nearestEdge(points: Point[], point: Point): { index: number; at: Point; distance: number } {
  let best = { index: 0, at: points[0], distance: Infinity }
  points.forEach((a, index) => {
    const b = points[(index + 1) % points.length]
    const length = (b.x - a.x) ** 2 + (b.y - a.y) ** 2
    const t = length ? Math.max(0, Math.min(1, ((point.x - a.x) * (b.x - a.x) + (point.y - a.y) * (b.y - a.y)) / length)) : 0
    const at = { x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) }
    const distance = Math.hypot(point.x - at.x, point.y - at.y)
    if (distance < best.distance) best = { index, at, distance }
  })
  return best
}

export interface Guides { x?: number; y?: number }
export interface SnapOptions {
  /** Izgara adımı; 0 ızgaraya yapışmayı kapatır. */
  step: number
  /** Yapışılacak köşeler ve hizalanacak noktalar. */
  targets: Point[]
  /** Izgara biriminde yakalama mesafesi (yakınlaştırmaya göre küçülür). */
  threshold: number
}

/**
 * Önce bir köşeye, sonra (eksen başına) başka bir köşenin hizasına, en son ızgaraya yapışır.
 * Hizalanan eksen için kılavuz çizgisi döner.
 */
export function snapPoint(point: Point, { step, targets, threshold }: SnapOptions): { point: Point; guides: Guides; vertex: boolean } {
  let vertex: Point | undefined, nearest = threshold
  for (const target of targets) {
    const distance = Math.hypot(target.x - point.x, target.y - point.y)
    if (distance <= nearest) { nearest = distance; vertex = target }
  }
  if (vertex) return { point: { ...vertex }, guides: { x: vertex.x, y: vertex.y }, vertex: true }
  const grid = (value: number) => step ? Math.round(value / step) * step : round2(value)
  let x = grid(point.x), y = grid(point.y)
  const guides: Guides = {}
  let bestX = threshold, bestY = threshold
  for (const target of targets) {
    const dx = Math.abs(target.x - point.x), dy = Math.abs(target.y - point.y)
    if (dx <= bestX) { bestX = dx; x = target.x; guides.x = target.x }
    if (dy <= bestY) { bestY = dy; y = target.y; guides.y = target.y }
  }
  return { point: { x: round2(x), y: round2(y) }, guides, vertex: false }
}

export const clampPoint = (point: Point, width: number, height: number): Point =>
  ({ x: Math.max(0, Math.min(width, point.x)), y: Math.max(0, Math.min(height, point.y)) })

/** Çizim sırasında Shift: son noktaya göre yatay, dikey veya 45° doğrultu. */
export function constrainAngle(from: Point, to: Point): Point {
  const dx = to.x - from.x, dy = to.y - from.y
  const angle = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4)
  const length = Math.hypot(dx, dy)
  return { x: round2(from.x + Math.cos(angle) * length), y: round2(from.y + Math.sin(angle) * length) }
}
