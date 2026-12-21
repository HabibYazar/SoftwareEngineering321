import { cleanPlan } from './plan.ts'
import type { InventoryBed } from './inventory.ts'

export type Kind = 'room' | 'area' | 'wall' | 'door' | 'bed'
export const kinds: Kind[] = ['area', 'room', 'wall', 'door', 'bed']
// Rooms use a fixed vocabulary plus a short code. Free text could carry patient details into browser storage.
export const roomTags = {
  patient: 'Patient room', isolation: 'Isolation room', station: 'Nurse station', treatment: 'Treatment room',
  corridor: 'Corridor', bathroom: 'Bathroom', storage: 'Storage', waiting: 'Waiting area',
} as const
export type RoomTag = keyof typeof roomTags
export type Element = { kind: Kind; id: string; x: number; y: number; w: number; h: number; tag?: RoomTag; code?: string }
export type Guide = { axis: 'x' | 'y'; at: number }

export const W = 960, H = 560
const GRID = 10, MIN = 60, SNAP = 8
const codePattern = /^[A-Z0-9-]{1,6}$/
export const cleanCode = (value: string) => value.toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 6)
export const clamp = (v: number, max: number) => Math.min(Math.max(0, v), max)
export const snap = (v: number) => Math.round(v / GRID) * GRID
const outline = (kind: Kind) => kind === 'room' || kind === 'area'
export const resizable = (kind: Kind) => outline(kind) || kind === 'wall'

export function inside(b: Element, r: Element) {
  return b.kind === 'bed' && b.x >= r.x && b.y >= r.y && b.x + b.w <= r.x + r.w && b.y + b.h <= r.y + r.h
}
const carried = (item: Element, owner: Element) => owner.kind === 'room' && inside(item, owner)

export function changePlan(plan: Element[], id: string, dx: number, dy: number, resize = false) {
  const selected = plan.find(s => s.id === id)
  if (!selected) return plan
  const { x, y, w, h, kind } = selected
  if (resize && resizable(kind)) {
    const wall = kind === 'wall'
    const width = wall ? clamp(x + w + dx, W) - x : Math.max(MIN, clamp(w + dx, W - x))
    const height = wall ? clamp(y + h + dy, H) - y : Math.max(MIN, clamp(h + dy, H - y))
    if (!width && !height) return plan
    return plan.map(s => s === selected ? { ...s, w: width, h: height } : s)
  }
  const mx = clamp(x + dx + Math.min(0, w), W - Math.abs(w)) - Math.min(0, w) - x
  const my = clamp(y + dy + Math.min(0, h), H - Math.abs(h)) - Math.min(0, h) - y
  return plan.map(s => s === selected || carried(s, selected) ? { ...s, x: s.x + mx, y: s.y + my } : s)
}

/** Resize from any corner. The opposite corner stays where it is. */
export function resizeCorner(plan: Element[], id: string, corner: 'nw' | 'ne' | 'sw' | 'se', dx: number, dy: number) {
  return plan.map(s => {
    if (s.id !== id || !outline(s.kind)) return s
    let left = s.x, top = s.y, right = s.x + s.w, bottom = s.y + s.h
    if (corner.includes('w')) left = clamp(Math.min(snap(left + dx), right - MIN), W)
    else right = clamp(Math.max(snap(right + dx), left + MIN), W)
    if (corner.includes('n')) top = clamp(Math.min(snap(top + dy), bottom - MIN), H)
    else bottom = clamp(Math.max(snap(bottom + dy), top + MIN), H)
    return { ...s, x: left, y: top, w: right - left, h: bottom - top }
  })
}

const lines = (from: number, size: number) => [from, from + size / 2, from + size]
/** Snap a moving element to edges and centres of its neighbours, otherwise to the grid. */
export function align(plan: Element[], id: string, dx: number, dy: number): { dx: number; dy: number; guides: Guide[] } {
  const moving = plan.find(s => s.id === id)
  if (!moving) return { dx, dy, guides: [] }
  const others = plan.filter(s => s !== moving && !carried(s, moving) && s.kind !== 'wall')
  const guides: Guide[] = []
  function axis(name: 'x' | 'y', delta: number) {
    const size = name === 'x' ? moving!.w : moving!.h, start = moving![name]
    let best: { shift: number; at: number } | undefined
    for (const other of others) for (const at of lines(other[name], name === 'x' ? other.w : other.h))
      for (const edge of lines(start + delta, size)) {
        const shift = at - edge
        if (Math.abs(shift) <= SNAP && (!best || Math.abs(shift) < Math.abs(best.shift))) best = { shift, at }
      }
    if (!best) return snap(start + delta) - start
    guides.push({ axis: name, at: best.at })
    return Math.round(delta + best.shift)
  }
  const result = { dx: axis('x', dx), dy: axis('y', dy) }
  return { ...result, guides }
}

/** Put a door on the closest wall or room edge, turned to match it. Undefined when nothing is near. */
export function doorAt(plan: Element[], x: number, y: number, reach = 40) {
  let best: { away: number; door: { x: number; y: number; w: number; h: number } } | undefined
  const edge = (flat: boolean, at: number, from: number, to: number) => {
    if (to - from < 50) return
    const along = Math.min(Math.max(snap((flat ? x : y) - 25), from), to - 50)
    const away = Math.hypot(at - (flat ? y : x), along + 25 - (flat ? x : y))
    if (away > reach || (best && best.away <= away)) return
    best = { away, door: flat ? { x: along, y: clamp(at - 5, H - 10), w: 50, h: 10 } : { x: clamp(at - 5, W - 10), y: along, w: 10, h: 50 } }
  }
  for (const s of plan) {
    const right = s.x + s.w, bottom = s.y + s.h
    if (s.kind === 'wall') {
      if (!s.h) edge(true, s.y, Math.min(s.x, right), Math.max(s.x, right))
      else if (!s.w) edge(false, s.x, Math.min(s.y, bottom), Math.max(s.y, bottom))
    } else if (outline(s.kind)) {
      edge(true, s.y, s.x, right); edge(true, bottom, s.x, right); edge(false, s.x, s.y, bottom); edge(false, right, s.y, bottom)
    }
  }
  return best?.door
}

export function rotate(plan: Element[], id: string) {
  return plan.map(s => {
    if (s.id !== id || (s.kind !== 'bed' && s.kind !== 'door')) return s
    return { ...s, x: clamp(snap(s.x + (s.w - s.h) / 2), W - s.h), y: clamp(snap(s.y + (s.h - s.w) / 2), H - s.w), w: s.h, h: s.w }
  })
}

/** Beds whose footprints collide. Reported to the user, never silently moved. */
export function collisions(plan: Element[]) {
  const beds = plan.filter(s => s.kind === 'bed'), found = new Set<string>()
  beds.forEach((a, i) => beds.slice(i + 1).forEach(b => {
    if (a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h) { found.add(a.id); found.add(b.id) }
  }))
  return found
}

const bedShape = (value: { w: number; h: number }) => (value.w === 100 && value.h === 60) || (value.w === 60 && value.h === 100)
const doorShape = (value: { w: number; h: number }) => (value.w === 50 && value.h === 10) || (value.w === 10 && value.h === 50)

export function sanitize(raw: unknown, beds: { id: string }[]): Element[] {
  if (!Array.isArray(raw)) throw Error('Invalid layout')
  const ids = new Set<string>()
  const result: Element[] = []
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue
    const { id, kind, x, y, w, h, tag, code } = item
    if (typeof id !== 'string' || ids.has(id) || !kinds.includes(kind)) continue
    if (kind === 'bed' ? !beds.some(b => b.id === id) || !bedShape({ w, h }) : !/^s[0-9]+$/.test(id)) continue
    if (![x, y, w, h].every(Number.isFinite) || x < 0 || y < 0 || x > W || y > H || x + w > W || y + h > H || x + w < 0 || y + h < 0) continue
    if (kind === 'wall' ? !w && !h : kind === 'door' ? !doorShape({ w, h }) : kind !== 'bed' && (w < MIN || h < MIN)) continue
    ids.add(id)
    result.push({ id, kind, x, y, w, h,
      ...(outline(kind) && typeof tag === 'string' && Object.hasOwn(roomTags, tag) ? { tag: tag as RoomTag } : {}),
      ...(outline(kind) && typeof code === 'string' && codePattern.test(code) ? { code } : {}) })
  }
  return result
}

export function slot(plan: Element[], id: string, room?: Element): Element | undefined {
  const bounds = room ?? { x: 0, y: 0, w: W, h: H }
  for (let y = bounds.y + 30; y + 60 <= bounds.y + bounds.h; y += 80)
    for (let x = bounds.x + 10; x + 100 <= bounds.x + bounds.w; x += 120)
      if (!plan.some(s => s.kind === 'bed' && x < s.x + s.w && s.x < x + 100 && y < s.y + s.h && s.y < y + 60))
        return { kind: 'bed', id, x, y, w: 100, h: 60 }
}

/** Reflow the beds already inside a room into tidy rows. Returns the same plan if they do not fit. */
export function tidyRoom(plan: Element[], id: string) {
  const room = plan.find(s => s.id === id && s.kind === 'room')
  if (!room) return plan
  const members = plan.filter(s => carried(s, room))
  let next = plan.filter(s => !members.includes(s))
  for (const bed of members) {
    const place = slot(next, bed.id, room)
    if (!place) return plan
    next = [...next, place]
  }
  return next
}

/** A starting point only: evenly divided rooms on both sides of a corridor, holding every bed that fits. */
export function suggestPlan(beds: { id: string }[]): Element[] {
  if (!beds.length) return []
  const perRoom = beds.length <= 16 ? 2 : 4
  const rooms = Math.min(8, Math.ceil(beds.length / perRoom))
  const columns = Math.ceil(rooms / 2)
  const width = Math.min(460, Math.floor(920 / columns / GRID) * GRID), left = snap((W - width * columns) / 2)
  const plan: Element[] = [{ kind: 'area', id: 's1', x: left, y: 240, w: width * columns, h: 80, tag: 'corridor' }]
  let waiting = beds.map(b => b.id)
  for (let i = 0; i < rooms; i++) {
    const top = i < columns
    const room: Element = { kind: 'room', id: 's' + (i + 2), x: left + (i % columns) * width, y: top ? 30 : 320, w: width, h: 210,
      tag: 'patient', code: String(i + 1) }
    plan.push(room, { kind: 'door', id: 's' + (i + 100), x: snap(room.x + width / 2 - 25), y: top ? 235 : 315, w: 50, h: 10 })
    for (const [n, id] of waiting.slice(0, perRoom).entries()) {
      // Two beds stand side by side with the head to the wall. Larger rooms use two rows.
      const bed: Element | undefined = perRoom === 2 ? { kind: 'bed', id, x: snap(room.x + width * (n + .5) / 2 - 30), y: room.y + 40, w: 60, h: 100 }
        : slot(plan, id, room)
      if (bed) { plan.push(bed); waiting = waiting.filter(v => v !== id) }
    }
  }
  return plan
}

// Browser-only adapter. A shared implementation would need revision checks and server authorization.
const key = (ward: string) => 'hms.plan.v2:' + ward
export const localPlans = {
  has(ward: string) {
    try { return localStorage.getItem(key(ward)) !== null } catch { return false }
  },
  read(ward: string, beds: InventoryBed[]) {
    const stored = localStorage.getItem(key(ward))
    if (stored !== null) return sanitize(JSON.parse(stored), beds)
    const previous = localStorage.getItem('hms.plan.v1:' + ward)
    if (previous === null) return sanitize(suggestPlan(beds), beds)
    const legacy = cleanPlan(JSON.parse(previous), beds)
    const plan: Element[] = legacy.shapes.map((s, i) => {
      const x = snap(s.x * W / 100), y = snap(s.y * H / 100), ex = snap(s.endX * W / 100), ey = snap(s.endY * H / 100)
      return s.kind === 'wall' ? { kind: s.kind, id: 's' + i, x, y, w: ex - x, h: ey - y }
        : { kind: s.kind, id: 's' + i, x: Math.min(x, ex), y: Math.min(y, ey), w: Math.abs(x - ex), h: Math.abs(y - ey) }
    })
    const order = new Set([...legacy.layout.filter(s => s.type === 'bed').map(s => s.id), ...beds.map(b => b.id)])
    for (const id of order) {
      const item = slot(plan, id)
      if (item) plan.push(item)
    }
    return sanitize(plan, beds)
  },
  write(ward: string, plan: Element[], beds: { id: string }[]) {
    const clean = sanitize(plan, beds)
    localStorage.setItem(key(ward), JSON.stringify(clean))
    return clean
  },
}

/** Portable file: geometry and bed ids only. The ward id prevents applying it to a different ward. */
export function exportPlan(ward: string, plan: Element[]) {
  return JSON.stringify({ format: 'hms-floor-plan', version: 2, ward, plan }, null, 1)
}
export function importPlan(text: string, ward: string, beds: { id: string }[]) {
  const data = JSON.parse(text)
  if (data?.format !== 'hms-floor-plan' || data.version !== 2 || data.ward !== ward) throw Error('Wrong floor plan file')
  return sanitize(data.plan, beds)
}
