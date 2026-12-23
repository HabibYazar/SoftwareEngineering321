import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent, type KeyboardEvent, type PointerEvent } from 'react'
import { useFeedback } from '../components/FeedbackProvider'
import { formatDateTime } from '../components/time'
import { Alert, Button, Icon, IconButton, type IconName } from '../components/ui'
import { useResource } from '../components/useResource'
import { WorkflowError } from '../sprintWorkflows/http'
import { Resource, SelectField, useAction } from '../sprintWorkflows/ui'
import { bedStatusLabels, type InventoryBed, type InventoryWard } from '../wards/inventory'
import { BuildingManager } from './BuildingManager'
import { BedLegend, bedTooltip, cell, FloorCanvas, pointOf, useViewport, ZoomControls, zoneColor, type CanvasElement, type TooltipContent } from './FloorCanvas'
import { FloorDialog, type FloorDraft } from './FloorDialog'
import { center, centroid, clampPoint, constrainAngle, nearestEdge, outline, polygonProblem, polygonProblemText, round2, snapPoint, type Guides } from './geometry'
import { ElementProperties, FloorProperties } from './MapProperties'
import { bedBoxAt, boxBetween, commit, freeBedSpot, inDrawingOrder, layoutProblems, minimumSize, moveElements, newElementId, redo, resizeElement,
  roomOf, roomsInZone, startHistory, toDraft, undo, wardAt, withPoints, type Box, type Handle, type History, type Layout } from './mapLayout'
import { categoryLabel, elementLabels, floorTitle, type Building, type FacilityMap, type FacilityService, type Floor, type MapElementInput, type Point } from './model'

type AreaType = 'ROOM' | 'SPACE' | 'ZONE'
type DrawShape = 'RECTANGLE' | 'POLYGON'
type Layer = 'building' | 'zones'
type Tool = { kind: 'select' } | { kind: 'pan' } | { kind: 'draw'; type: AreaType } | { kind: 'bed'; bedId: string }
type Drag =
  | { kind: 'move'; ids: string[]; start: Point }
  | { kind: 'resize'; id: string; handle: Handle }
  | { kind: 'vertex'; id: string; index: number }
  | { kind: 'rect'; type: AreaType; start: Point }
interface Draft { type: AreaType; points: Point[]; cursor?: Point }

const areaTools: { type: AreaType; icon: IconName; key: string; label: string }[] = [
  { type: 'ROOM', icon: 'bed', key: 'R', label: 'Room' },
  { type: 'SPACE', icon: 'square', key: 'S', label: 'Space' },
  { type: 'ZONE', icon: 'layers', key: 'Z', label: 'Zone' },
]
const handles: Handle[] = ['nw', 'ne', 'sw', 'se']
const defaultCategory: Record<AreaType, string | undefined> = { ROOM: undefined, SPACE: 'CORRIDOR', ZONE: 'OTHER' }
const defaultSize: Record<AreaType, [number, number]> = { ROOM: [12, 10], SPACE: [20, 4], ZONE: [24, 14] }
const shortcuts = 'V select · H pan (or hold Space / middle button) · R room · S space · Z zone · P rectangle/polygon · G grid · ' +
  'Enter or double-click closes a boundary · Backspace removes the last point · Delete removes · [ ] rotate a bed · Ctrl+Z / Ctrl+Y · Ctrl+S saves · Alt disables snapping'

export function MapEditor({ service, refresh = 0, wards, onDirtyChange, onSaved, onCreateBed }: {
  /** Yalnızca elle yenileme artırır; kaydedilmemiş değişiklik varken artmaz. */
  service: FacilityService; refresh?: number; wards: InventoryWard[]; onDirtyChange?: (dirty: boolean) => void; onSaved: () => void
  /** Yeni yatak, servis ve yatak yönetiminin yetkili akışıyla (POST /wards/{id}/beds) eklenir. */
  onCreateBed?: (wardId: string, label: string, signal: AbortSignal) => Promise<void>
}) {
  const [revision, setRevision] = useState(0)
  const [floorId, setFloorId] = useState('')
  const [dialog, setDialog] = useState<FloorDraft | null>(null)
  const [managing, setManaging] = useState(false)
  const [dirty, setDirty] = useState(false)
  const action = useAction()
  const { confirm } = useFeedback()
  // Yatak hastane genelinde tek yerdedir. Bu yüzden boştaki yatak listesi bütün katlara bakar.
  const load = useCallback(async (signal: AbortSignal) => {
    const [buildings, floors, departments] = await Promise.all([service.buildings(signal), service.floors(signal), service.departments(signal)])
    const maps = await Promise.all(floors.filter(floor => floor.elementCount > 0).map(floor => service.map(floor.id, signal)))
    return { buildings, floors, departments, maps }
  }, [service])
  const resource = useResource(load, revision + refresh)
  const [loaded, setLoaded] = useState<{ buildings: Building[]; floors: Floor[]; departments: { id: string; name: string }[]; maps: FacilityMap[] }>()
  if (resource.state.status === 'success' && loaded !== resource.state.data) setLoaded(resource.state.data)
  useEffect(() => { onDirtyChange?.(dirty) }, [dirty, onDirtyChange])
  useEffect(() => () => onDirtyChange?.(false), [onDirtyChange])
  // Kaydedilmemiş değişiklikle sayfa kapatılırken tarayıcı uyarır.
  useEffect(() => {
    if (!dirty) return
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault() }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  if (!loaded || resource.state.status === 'error') return <Resource resource={resource} loading="Loading the map editor…">{() => null}</Resource>
  const floor = loaded.floors.find(item => item.id === floorId) ?? loaded.floors[0]
  const reload = () => setRevision(previous => previous + 1)
  const nextLevel = (buildingId: string) => {
    const levels = loaded.floors.filter(item => item.buildingId === buildingId).map(item => item.level)
    return levels.length ? Math.max(...levels) + 1 : 0
  }

  function leave(accept: () => void) {
    if (!dirty) { accept(); return }
    confirm({ title: 'Discard unsaved changes?', description: 'Changes to ' + floorTitle(floor) + ' that were not saved will be lost.',
      action: 'Discard changes', danger: true }, () => { setDirty(false); accept() })
  }

  return <div className="map-editor">
    <div className="map-toolbar">
      <SelectField label="Floor" value={floor?.id ?? ''} disabled={!floor || action.busy} onChange={event => {
        const next = event.target.value
        leave(() => setFloorId(next))
      }}>
        {!floor && <option value="">No floors yet</option>}
        {loaded.buildings.map(building => <optgroup key={building.id} label={building.name}>
          {loaded.floors.filter(item => item.buildingId === building.id).map(item =>
            <option key={item.id} value={item.id}>{item.name} (level {item.level})</option>)}
        </optgroup>)}
      </SelectField>
      <div className="map-tool-group">
        <Button variant="secondary" disabled={action.busy} onClick={() => leave(() => setManaging(true))}><Icon name="building" /> Buildings &amp; floors</Button>
        <Button variant="secondary" disabled={action.busy || !loaded.buildings.length} onClick={() => leave(() => {
          const buildingId = floor?.buildingId ?? loaded.buildings[0].id
          setDialog({ mode: 'create', buildingId, name: '', level: nextLevel(buildingId) })
        })}><Icon name="plus" /> Add floor</Button>
        {floor && <Button variant="secondary" disabled={action.busy} onClick={() => leave(() => setDialog({ mode: 'edit', ...floor }))}><Icon name="edit" /> Edit floor</Button>}
        {floor && <Button variant="secondary" disabled={action.busy} title="Copy this floor’s rooms, spaces and zones to a new floor. Beds are not copied."
          onClick={() => leave(() => setDialog({ mode: 'duplicate', sourceId: floor.id, buildingId: floor.buildingId, name: floor.name + ' (copy)',
            level: nextLevel(floor.buildingId) }))}><Icon name="copy" /> Duplicate</Button>}
        {floor && <Button variant="secondary" disabled={action.busy || floor.elementCount > 0 || dirty}
          title={floor.elementCount > 0 ? 'Remove every element from this floor first.' : undefined} onClick={() => {
            confirm({ title: 'Delete floor?', description: floorTitle(floor) + ' will be removed from the hospital map.', action: 'Delete floor', danger: true },
              () => void action.run(signal => service.deleteFloor(floor.id, signal), () => { setFloorId(''); reload(); onSaved(); return 'Floor deleted.' }, reload))
          }}><Icon name="trash" /> Delete floor</Button>}
      </div>
    </div>
    {managing && <BuildingManager service={service} buildings={loaded.buildings} floors={loaded.floors} onClose={() => setManaging(false)}
      onChanged={() => { reload(); onSaved() }} onOpenFloor={id => { setFloorId(id); setManaging(false) }}
      onFloorDialog={draft => { setManaging(false); setDialog(draft) }} />}
    {dialog && <FloorDialog draft={dialog} buildings={loaded.buildings} service={service} onClose={() => setDialog(null)} onSaved={saved => {
      setDialog(null); setFloorId(saved.id); reload(); onSaved()
    }} />}
    {!loaded.buildings.length ? <div className="map-empty"><p className="table-empty" role="status">Create a building to start drawing the hospital map.</p>
      <Button onClick={() => setManaging(true)}><Icon name="building" /> Add a building</Button></div>
      : floor ? <FloorEditor key={floor.id + ':' + floor.version} service={service} wards={wards} departments={loaded.departments}
        map={loaded.maps.find(map => map.floor.id === floor.id) ?? { floor, elements: [] }}
        otherMaps={loaded.maps.filter(map => map.floor.id !== floor.id)} reloading={resource.state.status === 'loading'} onDirty={setDirty}
        onReload={() => { setDirty(false); reload() }} onSaved={() => { setDirty(false); reload(); onSaved() }} onCreateBed={onCreateBed} />
      : <p className="table-empty" role="status">Add the first floor to start drawing the hospital map.</p>}
  </div>
}

function FloorEditor({ service, map, otherMaps, wards, departments, reloading, onDirty, onReload, onSaved, onCreateBed }: {
  service: FacilityService; map: FacilityMap; otherMaps: FacilityMap[]; wards: InventoryWard[]; departments: { id: string; name: string }[]
  reloading: boolean; onDirty: (dirty: boolean) => void; onReload: () => void; onSaved: () => void
  onCreateBed?: (wardId: string, label: string, signal: AbortSignal) => Promise<void>
}) {
  const { floor } = map
  const [initial] = useState<Layout>(() => ({ grid: { width: floor.gridWidth, height: floor.gridHeight }, elements: toDraft(map.elements) }))
  const [history, setHistory] = useState<History<Layout>>(() => startHistory(initial))
  const [tool, setToolState] = useState<Tool>({ kind: 'select' })
  const [drawShape, setDrawShape] = useState<DrawShape>('POLYGON')
  const [layer, setLayer] = useState<Layer>('building')
  const [selectedId, setSelectedId] = useState('')
  const [drag, setDrag] = useState<Drag | null>(null)
  const [preview, setPreview] = useState<{ elements?: MapElementInput[]; box?: Box; guides?: Guides } | null>(null)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [showGrid, setShowGrid] = useState(true)
  const [snapping, setSnapping] = useState(true)
  const [showZones, setShowZones] = useState(true)
  const [showLabels, setShowLabels] = useState(true)
  const [checked, setChecked] = useState(false)
  const [announcement, setAnnouncement] = useState<{ text: string; tone?: 'error' }>({ text: '' })
  const [pendingBed, setPendingBed] = useState<{ wardId: string; label: string } | null>(null)
  const action = useAction()
  const bedAction = useAction()
  const { confirm } = useFeedback()
  const frame = useRef<HTMLDivElement>(null)
  // Kayıttan sonra yeni sürüm gelene kadar düzenleme kapalıdır; aksi halde ara değişiklikler kaybolurdu.
  const busy = action.busy || reloading
  const layout = history.present
  const { grid } = layout
  const view = useViewport(grid)
  const dirty = layout !== initial
  useEffect(() => { onDirty(dirty) }, [dirty, onDirty])

  const beds = useMemo(() => new Map(wards.flatMap(ward => ward.beds.map(bed => [bed.id, { ...bed, ward }] as const))), [wards])
  const wardName = (id: string) => wards.find(ward => ward.id === id)?.name ?? 'another ward'
  const bedName = (id: string) => beds.get(id)?.label ?? map.elements.find(element => element.bedId === id)?.label ?? ''
  const departmentName = (id?: string) => departments.find(item => item.id === id)?.name
  const problems = layoutProblems(layout, { ward: wardName, bed: bedName })
  const selected = layout.elements.find(element => element.id === selectedId)
  const placed = new Set([...layout.elements, ...otherMaps.flatMap(other => other.elements)].flatMap(element => element.bedId ? [element.bedId] : []))
  const unplaced = wards.filter(ward => ward.active).map(ward => ({ ward, beds: ward.beds.filter(bed => !placed.has(bed.id)) })).filter(group => group.beds.length)

  // Yetkili akışla oluşturulan yatak envanter yenilenince yerleştirme aracına alınır.
  useEffect(() => {
    if (!pendingBed) return
    const bed = wards.find(ward => ward.id === pendingBed.wardId)?.beds.find(item => item.label === pendingBed.label && !placed.has(item.id))
    if (bed) { setPendingBed(null); setTool({ kind: 'bed', bedId: bed.id }); setAnnouncement({ text: `Bed ${bed.label} created. Click inside a room of ${wardName(pendingBed.wardId)} to place it.` }) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wards, pendingBed])

  const snapTargets = useMemo(() => layout.elements.filter(element => element.type !== 'BED').flatMap(element => outline(element).map(point => ({ ...point, id: element.id }))),
    [layout.elements])

  function setTool(next: Tool) {
    setToolState(next)
    setDraft(null)
    if (next.kind === 'draw') setLayer(next.type === 'ZONE' ? 'zones' : 'building')
    if (next.kind === 'bed') setLayer('building')
  }
  const change = (elements: MapElementInput[], nextGrid = grid) => setHistory(previous =>
    elements === previous.present.elements && nextGrid === previous.present.grid ? previous : commit(previous, { grid: nextGrid, elements }))
  const update = (id: string, values: Partial<MapElementInput>) => change(layout.elements.map(element => element.id === id ? { ...element, ...values } : element))
  const replace = (next: MapElementInput) => change(layout.elements.map(element => element.id === next.id ? next : element))
  const say = (text: string, tone?: 'error') => setAnnouncement({ text, tone })
  useEffect(() => {
    if (!announcement.text) return
    const timer = window.setTimeout(() => setAnnouncement({ text: '' }), announcement.tone === 'error' ? 9000 : 5000)
    return () => window.clearTimeout(timer)
  }, [announcement])

  function add(element: MapElementInput, message: string) {
    change([...layout.elements, element])
    setSelectedId(element.id)
    setToolState({ kind: 'select' })
    say(message)
  }
  function newArea(type: AreaType, geometry: Pick<MapElementInput, 'shape' | 'x' | 'y' | 'width' | 'height' | 'points'>) {
    const middle = geometry.points ? centroid(geometry.points) : center(geometry)
    const wardId = type === 'ROOM' ? wardAt(layout.elements, middle) : undefined
    const category = defaultCategory[type]
    add({ id: newElementId(), type, ...geometry, ...(category ? { category } : {}), ...(wardId ? { wardId } : {}) },
      `${elementLabels[type]} drawn. ${type === 'ROOM' ? 'Enter its number and ward.' : 'Name it and choose its category.'}`)
  }
  function finishDraft(points = draft?.points ?? []) {
    if (!draft) return
    const problem = polygonProblem(points)
    if (problem) { say(polygonProblemText[problem], 'error'); return }
    newArea(draft.type, withPoints({ id: '', type: draft.type, shape: 'POLYGON', x: 0, y: 0, width: 1, height: 1 }, points))
    setDraft(null)
  }
  /** Yatak yalnızca kendi servisinin odasına konur; geçersiz konumda eklenmez. */
  function addBed(bedId: string, box: Box) {
    const bed = beds.get(bedId)
    if (!bed || placed.has(bedId)) return
    const element: MapElementInput = { id: newElementId(), type: 'BED', shape: 'RECTANGLE', bedId, wardId: bed.ward.id, ...box }
    const room = roomOf(layout.elements, element)
    if (!room) { say(`Bed ${bed.label} must be placed inside a room. Click inside a room of ${bed.ward.name}.`, 'error'); return }
    if (room.wardId !== bed.ward.id) { say(`Room ${room.label ?? ''} belongs to ${wardName(room.wardId ?? '')}. Bed ${bed.label} can only stand in a room of ${bed.ward.name}.`, 'error'); return }
    add(element, `Bed ${bed.label} placed in room ${room.label ?? ''}.`)
  }
  function placeInRoom(bedId: string, room: MapElementInput) {
    const spot = freeBedSpot(layout.elements, room)
    if (!spot) { say(`Room ${room.label ?? ''} has no free space for another bed. Enlarge the room or move a bed.`, 'error'); return }
    addBed(bedId, spot)
  }
  function remove(id: string) {
    const element = layout.elements.find(item => item.id === id)
    if (!element) return
    if (element.type === 'BED') {
      change(layout.elements.filter(item => item.id !== id))
      setSelectedId('')
      say('Bed ' + bedName(element.bedId!) + ' removed from the map. The bed record and any admission are kept.')
      return
    }
    const inside = element.type === 'ROOM' ? layout.elements.filter(item => item.type === 'BED' && roomOf(layout.elements, item)?.id === id) : []
    const name = element.type === 'ROOM' ? 'room ' + (element.label ?? '') : (element.label || categoryLabel(element.type, element.category) || '') + ' ' + elementLabels[element.type].toLowerCase()
    confirm({ title: `Delete ${name.trim()}?`, action: 'Delete', danger: true,
      description: element.type === 'ZONE' ? 'Only the zone boundary is removed. Rooms and beds inside it stay where they are.'
        : inside.length ? `${inside.length} ${inside.length === 1 ? 'bed is' : 'beds are'} inside. They are removed from the map too; the bed records are kept. You can undo this.`
        : 'The boundary is removed from this floor. You can undo this before saving.' }, () => {
      const gone = new Set([id, ...inside.map(item => item.id)])
      change(layout.elements.filter(item => !gone.has(item.id)))
      setSelectedId('')
      say(`${name.trim()} deleted.`)
    })
  }
  function rotate(id: string, by: number) {
    const element = layout.elements.find(item => item.id === id)
    if (element?.type !== 'BED') return
    const rotation = ((element.rotation ?? 0) + by + 360) % 360
    update(id, { rotation })
    say(`Bed ${bedName(element.bedId!)} rotated to ${rotation}°.`)
  }

  /** Taşıma sonucu: yatak kendi servisinin bir odasında kalmalıdır; hastası yatan yatağın odası değişiyorsa onay istenir. */
  function commitMove(next: MapElementInput[]) {
    const movedBeds = next.filter(element => element.type === 'BED' && layout.elements.find(item => item.id === element.id) !== element)
    for (const bed of movedBeds) {
      const room = roomOf(next, bed)
      if (!room || room.wardId !== bed.wardId) {
        say(`Bed ${bedName(bed.bedId!)} must stay inside a room of ${wardName(bed.wardId ?? '')}. The move was cancelled.`, 'error')
        return
      }
    }
    const relocated = movedBeds.filter(bed => {
      const before = layout.elements.find(item => item.id === bed.id)!
      return beds.get(bed.bedId!)?.status === 'OCCUPIED' && roomOf(layout.elements, before)?.id !== roomOf(next, bed)?.id
    })
    if (!relocated.length) { change(next); return }
    const bed = relocated[0]
    confirm({ title: `Move occupied bed ${bedName(bed.bedId!)}?`, action: 'Move bed',
      description: `A patient is admitted to this bed. Moving it to room ${roomOf(next, bed)?.label ?? ''} changes only its physical location on the map; the admission, ward and patient record are not changed.` },
    () => change(next))
  }

  function gridPoint(event: PointerEvent<SVGSVGElement> | DragEvent<SVGSVGElement>) {
    const svg = event.currentTarget
    const raw = pointOf(svg, event.clientX, event.clientY)
    const scale = svg.getScreenCTM()?.a ?? 1
    return { raw: { x: raw.x / cell, y: raw.y / cell }, threshold: 9 / (scale * cell) }
  }
  function snapped(raw: Point, threshold: number, free: boolean, exceptId?: string, extra: Point[] = []) {
    if (free) return { point: clampPoint({ x: round2(raw.x), y: round2(raw.y) }, grid.width, grid.height), guides: {} as Guides }
    const targets = [...snapTargets.filter(target => target.id !== exceptId), ...extra]
    const result = snapPoint(raw, { step: snapping ? 1 : 0, targets, threshold })
    return { point: clampPoint(result.point, grid.width, grid.height), guides: result.guides }
  }

  function pointerDown(event: PointerEvent<SVGSVGElement>) {
    if (event.button !== 0 || busy) return
    const { raw, threshold } = gridPoint(event)
    const target = event.target as Element
    if (tool.kind === 'pan') return
    if (tool.kind === 'draw') {
      if (drawShape === 'RECTANGLE') {
        event.currentTarget.setPointerCapture(event.pointerId)
        setDrag({ kind: 'rect', type: tool.type, start: snapped(raw, threshold, event.altKey).point })
        return
      }
      const points = draft?.points ?? []
      let { point } = snapped(raw, threshold, event.altKey, undefined, points)
      if (event.shiftKey && points.length) point = constrainAngle(points[points.length - 1], point)
      // İlk noktaya tıklamak sınırı kapatır.
      if (points.length >= 3 && Math.hypot(point.x - points[0].x, point.y - points[0].y) <= threshold * 1.2) { finishDraft(points); return }
      if (event.detail >= 2 && points.length >= 3) { finishDraft(points); return }
      setDraft({ type: tool.type, points: [...points, point], cursor: point })
      return
    }
    if (tool.kind === 'bed') {
      const { point } = snapped(raw, threshold, true)
      addBed(tool.bedId, bedBoxAt({ x: Math.round(point.x), y: Math.round(point.y) }, grid))
      return
    }
    const vertex = target.getAttribute('data-vertex')
    if (vertex !== null && selected?.points) {
      const index = Number(vertex)
      if (event.altKey || event.detail >= 2) {
        if (selected.points.length <= 3) { say('A boundary needs at least three points.', 'error'); return }
        replace(withPoints(selected, selected.points.filter((_, i) => i !== index)))
        say('Point removed.')
        return
      }
      event.currentTarget.setPointerCapture(event.pointerId)
      setDrag({ kind: 'vertex', id: selected.id, index })
      return
    }
    const midpoint = target.getAttribute('data-midpoint')
    if (midpoint !== null && selected?.points) {
      const index = Number(midpoint)
      const a = selected.points[index], b = selected.points[(index + 1) % selected.points.length]
      const points = [...selected.points]
      points.splice(index + 1, 0, { x: round2((a.x + b.x) / 2), y: round2((a.y + b.y) / 2) })
      const next = withPoints(selected, points)
      setPreview({ elements: layout.elements.map(element => element.id === next.id ? next : element) })
      event.currentTarget.setPointerCapture(event.pointerId)
      setDrag({ kind: 'vertex', id: selected.id, index: index + 1 })
      return
    }
    const handle = target.getAttribute('data-handle') as Handle | null
    if (handle && selected) { event.currentTarget.setPointerCapture(event.pointerId); setDrag({ kind: 'resize', id: selected.id, handle }); return }
    const id = target.closest('.map-interactive')?.getAttribute('data-id') ?? ''
    setSelectedId(id)
    if (!id) return
    // Çift tıklama kenara köşe ekler.
    const element = layout.elements.find(item => item.id === id)
    if (event.detail >= 2 && element?.points) {
      const edge = nearestEdge(element.points, raw)
      if (edge.distance <= threshold * 2) {
        const points = [...element.points]
        points.splice(edge.index + 1, 0, { x: round2(edge.at.x), y: round2(edge.at.y) })
        replace(withPoints(element, points))
        say('Point added. Drag it to reshape the boundary.')
        return
      }
    }
    event.currentTarget.setPointerCapture(event.pointerId)
    setDrag({ kind: 'move', ids: [id], start: raw })
  }
  function pointerMove(event: PointerEvent<SVGSVGElement>) {
    const { raw, threshold } = gridPoint(event)
    if (!drag) {
      if (tool.kind === 'draw' && drawShape === 'POLYGON' && draft) {
        const last = draft.points[draft.points.length - 1]
        let { point, guides } = snapped(raw, threshold, event.altKey, undefined, draft.points)
        if (event.shiftKey && last) { point = constrainAngle(last, point); guides = {} }
        setDraft({ ...draft, cursor: point })
        setPreview({ guides })
      } else if (tool.kind === 'draw') setPreview({ guides: snapped(raw, threshold, event.altKey).guides })
      return
    }
    if (drag.kind === 'rect') {
      const { point, guides } = snapped(raw, threshold, event.altKey)
      setPreview({ box: boxBetween(drag.start, point, grid), guides })
    } else if (drag.kind === 'resize') {
      const { point, guides } = snapped(raw, threshold, event.altKey, drag.id)
      setPreview({ elements: layout.elements.map(element => element.id === drag.id ? resizeElement(element, drag.handle, point.x, point.y, grid) : element), guides })
    } else if (drag.kind === 'vertex') {
      const base = (preview?.elements ?? layout.elements).find(element => element.id === drag.id)
      if (!base?.points) return
      const others = base.points.filter((_, index) => index !== drag.index)
      const { point, guides } = snapped(raw, threshold, event.altKey, drag.id, others)
      const points = base.points.map((item, index) => index === drag.index ? point : item)
      const next = withPoints(base, points)
      setPreview({ elements: (preview?.elements ?? layout.elements).map(element => element.id === drag.id ? next : element), guides })
    } else {
      const dx = raw.x - drag.start.x, dy = raw.y - drag.start.y
      setPreview({ elements: moveElements(layout, drag.ids, dx, dy) })
    }
  }
  function pointerUp() {
    if (drag?.kind === 'rect') {
      const box = preview?.box
      const [width, height] = defaultSize[drag.type]
      const fallback = { x: Math.max(0, Math.min(grid.width - width, Math.round(drag.start.x - width / 2))),
        y: Math.max(0, Math.min(grid.height - height, Math.round(drag.start.y - height / 2))), width, height }
      newArea(drag.type, { shape: 'RECTANGLE', ...(box && box.width >= minimumSize && box.height >= minimumSize ? box : fallback) })
    } else if (drag?.kind === 'vertex' && preview?.elements) {
      const element = preview.elements.find(item => item.id === drag.id)
      const problem = element?.points && polygonProblem(element.points)
      if (problem) say(polygonProblemText[problem] + ' The change was not applied.', 'error')
      else change(preview.elements)
    } else if (drag?.kind === 'move' && preview?.elements) commitMove(preview.elements)
    else if (drag && preview?.elements) change(preview.elements)
    setDrag(null)
    setPreview(previous => previous?.guides && tool.kind === 'draw' ? { guides: previous.guides } : null)
  }
  const cancel = () => { setDrag(null); setPreview(null); setDraft(null) }

  function drop(event: DragEvent<SVGSVGElement>) {
    const bedId = event.dataTransfer.getData('text/plain')
    if (!beds.has(bedId)) return
    event.preventDefault()
    const { raw } = gridPoint(event)
    addBed(bedId, bedBoxAt({ x: Math.round(raw.x), y: Math.round(raw.y) }, grid))
  }

  function keyDown(event: KeyboardEvent<HTMLDivElement>) {
    if ((event.target as Element).closest('input, select, textarea, [role="dialog"]')) return
    const command = event.ctrlKey || event.metaKey
    const key = event.key.toLowerCase()
    if (command && key === 's') { event.preventDefault(); if (dirty && !busy) save(); return }
    if (busy) return
    if (command && key === 'z') setHistory(event.shiftKey ? redo : undo)
    else if (command && key === 'y') setHistory(redo)
    else if (event.key === 'Escape') { if (drag || draft) cancel(); else { setTool({ kind: 'select' }); setSelectedId('') } }
    else if (event.key === 'Enter' && draft) finishDraft()
    else if (event.key === 'Backspace' && draft) setDraft(draft.points.length > 1 ? { ...draft, points: draft.points.slice(0, -1) } : null)
    else if (selected && (event.key === 'Delete' || event.key === 'Backspace')) remove(selected.id)
    else if (selected?.type === 'BED' && (event.key === ']' || event.key === '[')) rotate(selected.id, (event.key === ']' ? 1 : -1) * (event.shiftKey ? 15 : 90))
    else if (!command && !event.altKey && key === 'v') setTool({ kind: 'select' })
    else if (!command && !event.altKey && key === 'h') setTool({ kind: 'pan' })
    else if (!command && !event.altKey && key === 'r') setTool({ kind: 'draw', type: 'ROOM' })
    else if (!command && !event.altKey && key === 's') setTool({ kind: 'draw', type: 'SPACE' })
    else if (!command && !event.altKey && key === 'z') setTool({ kind: 'draw', type: 'ZONE' })
    else if (!command && key === 'p') { setDrawShape(shape => shape === 'POLYGON' ? 'RECTANGLE' : 'POLYGON'); setDraft(null) }
    else if (!command && key === 'g') setShowGrid(value => !value)
    else if (selected && event.key.startsWith('Arrow')) {
      const dx = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0
      const dy = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0
      if (event.shiftKey) replace(resizeElement(selected, 'se', selected.x + selected.width + dx, selected.y + selected.height + dy, grid))
      else commitMove(moveElements(layout, [selected.id], dx, dy))
    } else return
    event.preventDefault()
  }

  function save() {
    setChecked(true)
    if (problems.length) { setSelectedId(problems[0].id); say(`Fix ${problems.length === 1 ? 'one problem' : problems.length + ' problems'} before saving.`, 'error'); return }
    void action.run(signal => service.save({ ...floor, gridWidth: grid.width, gridHeight: grid.height },
      inDrawingOrder(layout.elements).map(element => ({ ...element, ...(element.label ? { label: element.label.trim() } : {}) })), signal),
    saved => { onSaved(); return floorTitle(saved.floor) + ' saved.' })
  }
  function discard() {
    confirm({ title: 'Discard unsaved changes?', description: 'The floor returns to the last saved layout.', action: 'Discard changes', danger: true },
      () => { setHistory(startHistory(initial)); setSelectedId(''); cancel(); say('Changes discarded.') })
  }
  function createBed(wardId: string, label: string) {
    if (!onCreateBed) return
    void bedAction.run(signal => onCreateBed(wardId, label, signal), () => { setPendingBed({ wardId, label }); return 'Bed ' + label + ' created.' })
  }

  const shown = preview?.elements ?? layout.elements
  const drawn: CanvasElement[] = shown.map(element => element.type === 'BED' ? { ...element, bed: { status: beds.get(element.bedId!)?.status } } : element)
  const active = shown.find(element => element.id === selectedId)
  const labelOf = (element: CanvasElement) => element.type === 'BED' ? bedName(element.bedId!) : element.label
    || (element.wardId && element.type === 'ZONE' ? wardName(element.wardId) : element.departmentId ? departmentName(element.departmentId)
    : categoryLabel(element.type, element.category) ?? elementLabels[element.type])
  const interactive = (element: CanvasElement) => tool.kind === 'select' && (layer === 'zones' ? element.type === 'ZONE' : element.type !== 'ZONE')
  const conflict = action.error instanceof WorkflowError && ['CONCURRENT_UPDATE', 'FLOOR_NOT_FOUND'].includes(action.error.code)
  const serverProblems = action.error instanceof WorkflowError && action.error.code === 'VALIDATION_FAILED' ? action.error.message : ''
  const handleSize = 8 / view.zoom
  const tooltip = (element: CanvasElement): TooltipContent | null => {
    if (drag || draft) return null
    if (element.type === 'BED') {
      const room = roomOf(layout.elements, element)
      return bedTooltip(element, { label: bedName(element.bedId!), room: room?.label, ward: element.wardId ? wardName(element.wardId) : undefined })
    }
    if (element.type === 'ROOM') {
      const count = layout.elements.filter(item => item.type === 'BED' && roomOf(layout.elements, item)?.id === element.id).length
      return { title: 'Room ' + (element.label ?? '(no number)'), rows: [['Ward', element.wardId ? wardName(element.wardId) : 'Not set'], ['Beds', String(count)]] }
    }
    const rows: [string, string][] = [['Category', categoryLabel(element.type, element.category) ?? '–']]
    if (element.type === 'ZONE') rows.push(['Rooms inside', String(roomsInZone(layout.elements, element).length)])
    return { title: labelOf(element) ?? '', rows }
  }
  const guides = preview?.guides
  const status = busy ? { tone: 'busy', text: action.busy ? 'Saving…' : 'Loading…' } : dirty ? { tone: 'dirty', text: `Unsaved changes (${history.past.length})` }
    : { tone: 'saved', text: floor.updatedAt ? 'Saved ' + formatDateTime(floor.updatedAt) : 'No changes' }
  const hint = draft ? `${draft.points.length} ${draft.points.length === 1 ? 'point' : 'points'} · click the first point or Enter to close · Backspace undoes a point · Shift keeps 45°`
    : tool.kind === 'draw' ? (drawShape === 'POLYGON' ? `Click to place the ${elementLabels[tool.type].toLowerCase()} corners.` : `Drag to draw a ${elementLabels[tool.type].toLowerCase()}; click for a default size.`)
    : tool.kind === 'bed' ? `Click a room of ${beds.get(tool.bedId)?.ward.name ?? 'its ward'} to place bed ${bedName(tool.bedId)}.`
    : tool.kind === 'pan' ? 'Drag to pan · scroll to zoom.'
    : selected?.points ? 'Drag points to reshape · double-click an edge to add a point · Alt-click a point to remove it.'
    : layer === 'zones' ? 'Zones layer · rooms and beds are locked.'
    : 'Select to edit · drag to move (rooms carry their beds).'

  return <div className="map-editor" onKeyDown={keyDown} ref={frame}>
    <div className="map-tools" role="toolbar" aria-label="Map tools">
      <div className="map-tool-group">
        <IconButton icon="cursor" label="Select (V)" aria-pressed={tool.kind === 'select'} onClick={() => setTool({ kind: 'select' })} />
        <IconButton icon="hand" label="Pan (H)" aria-pressed={tool.kind === 'pan'} onClick={() => setTool({ kind: 'pan' })} />
      </div>
      <div className="map-tool-group" aria-label="Draw">
        {areaTools.map(item => <Button key={item.type} variant="tertiary" aria-pressed={tool.kind === 'draw' && tool.type === item.type} title={`Draw a ${item.label.toLowerCase()} (${item.key})`}
          onClick={() => { setTool({ kind: 'draw', type: item.type }); setSelectedId('') }}><Icon name={item.icon} /> {item.label}</Button>)}
        <div className="map-shape-toggle" role="group" aria-label="Boundary shape (P)">
          <IconButton icon="polygon" label="Polygon boundary" aria-pressed={drawShape === 'POLYGON'} onClick={() => { setDrawShape('POLYGON'); setDraft(null) }} />
          <IconButton icon="square" label="Rectangle boundary" aria-pressed={drawShape === 'RECTANGLE'} onClick={() => { setDrawShape('RECTANGLE'); setDraft(null) }} />
        </div>
      </div>
      <div className="map-tool-group">
        <IconButton icon="undo" label="Undo (Ctrl+Z)" disabled={!history.past.length || busy} onClick={() => setHistory(undo)} />
        <IconButton icon="redo" label="Redo (Ctrl+Y)" disabled={!history.future.length || busy} onClick={() => setHistory(redo)} />
      </div>
      <div className="map-tool-group" aria-label="View options">
        <IconButton icon="grid" label={showGrid ? 'Hide grid (G)' : 'Show grid (G)'} aria-pressed={showGrid} onClick={() => setShowGrid(value => !value)} />
        <IconButton icon="magnet" label={snapping ? 'Snap to grid: on' : 'Snap to grid: off'} aria-pressed={snapping} onClick={() => setSnapping(value => !value)} />
        <IconButton icon="layers" label={showZones ? 'Hide zones' : 'Show zones'} aria-pressed={showZones} onClick={() => setShowZones(value => !value)} />
        <IconButton icon="tag" label={showLabels ? 'Hide labels' : 'Show labels'} aria-pressed={showLabels} onClick={() => setShowLabels(value => !value)} />
        <IconButton icon="info" label={'Keyboard shortcuts: ' + shortcuts} title={shortcuts} onClick={() => say(shortcuts)} />
      </div>
      <div className="map-tool-group map-save-group">
        <ZoomControls view={view} />
        <span className="map-save-status" data-tone={status.tone} role="status">{status.text}</span>
        {dirty && <Button variant="secondary" disabled={busy} onClick={discard}>Discard</Button>}
        <Button disabled={!dirty || busy} loading={action.busy} onClick={save}><Icon name="save" /> Save</Button>
      </div>
    </div>
    <div className="map-subbar">
      <div className="segmented map-layer" role="group" aria-label="Editing layer">
        <button type="button" aria-pressed={layer === 'building'} onClick={() => { setLayer('building'); setSelectedId(''); if (tool.kind === 'draw' && tool.type === 'ZONE') setTool({ kind: 'select' }) }}>
          <Icon name="building" /> Rooms &amp; beds</button>
        <button type="button" aria-pressed={layer === 'zones'} onClick={() => { setLayer('zones'); setSelectedId(''); setShowZones(true); if (tool.kind !== 'draw' || tool.type !== 'ZONE') setTool({ kind: 'select' }) }}>
          <Icon name="layers" /> Zones</button>
      </div>
      <p className="map-hint" data-tone={announcement.tone} role="status" aria-live="polite" title={announcement.text || hint}>{announcement.text || hint}</p>
      {draft && <div className="map-draft-actions">
        <Button variant="secondary" className="button--compact" disabled={draft.points.length < 3} onClick={() => finishDraft()}>Close boundary</Button>
        <Button variant="tertiary" className="button--compact" onClick={cancel}>Cancel</Button>
      </div>}
    </div>
    {conflict && <Alert tone="error">{action.error!.code === 'CONCURRENT_UPDATE'
      ? 'Another administrator saved this floor after you opened it. Your changes were not saved and nothing was overwritten.' : action.error!.message}{' '}
      <button type="button" className="link-button" onClick={onReload}>Reload the latest version</button> (your unsaved changes will be discarded).</Alert>}
    {serverProblems && <Alert tone="error">The server rejected the layout: {serverProblems}</Alert>}
    <div className="map-layout">
      <div className="map-frame" data-layer={layer}>
        <FloorCanvas grid={grid} elements={drawn} view={view} label={floorTitle(floor) + ' map editor'} labelOf={labelOf} selectedId={selectedId}
          isInteractive={interactive} onSelect={element => { if (tool.kind === 'select') setSelectedId(element.id) }} showGrid={showGrid}
          showZones={showZones || layer === 'zones'} showLabels={showLabels} zonesOnTop={layer === 'zones'} wheelZoom tooltip={tooltip}
          isDimmed={element => layer === 'zones' ? element.type !== 'ZONE' : false}
          panning={tool.kind === 'pan'} svgProps={{
            'data-tool': tool.kind, onPointerDown: pointerDown, onPointerMove: pointerMove, onPointerUp: pointerUp,
            onPointerCancel: cancel, onDragOver: event => event.preventDefault(), onDrop: drop,
            onDoubleClick: event => { if (draft) { event.preventDefault(); finishDraft() } },
          } as Parameters<typeof FloorCanvas>[0]['svgProps']}>
          {guides?.x !== undefined && <line className="map-guide" x1={guides.x * cell} x2={guides.x * cell} y1={0} y2={grid.height * cell} />}
          {guides?.y !== undefined && <line className="map-guide" x1={0} x2={grid.width * cell} y1={guides.y * cell} y2={guides.y * cell} />}
          {preview?.box && <rect className="map-draft" x={preview.box.x * cell} y={preview.box.y * cell} width={preview.box.width * cell} height={preview.box.height * cell} />}
          {draft && <g className="map-draft-polygon" data-type={draft.type} style={draft.type === 'ZONE' ? { ['--zone' as string]: zoneColor({ category: 'OTHER' }) } : undefined}>
            {draft.points.length >= 2 && <path className="map-draft" d={'M' + [...draft.points, ...(draft.cursor ? [draft.cursor] : [])].map(point => `${point.x * cell} ${point.y * cell}`).join('L')} />}
            {draft.points.length === 1 && draft.cursor && <line className="map-draft" x1={draft.points[0].x * cell} y1={draft.points[0].y * cell} x2={draft.cursor.x * cell} y2={draft.cursor.y * cell} />}
            {draft.points.map((point, index) => <circle key={index} className="map-vertex" data-first={index === 0 || undefined} cx={point.x * cell} cy={point.y * cell} r={(index === 0 ? 5 : 3.5) / view.zoom} />)}
          </g>}
          {active && tool.kind === 'select' && <>
            {active.points && <>
              <path className="map-selection-box" d={`M${active.x * cell} ${active.y * cell}h${active.width * cell}v${active.height * cell}h${-active.width * cell}Z`} />
              {active.points.map((point, index) => {
                const next = active.points![(index + 1) % active.points!.length]
                return <circle key={'m' + index} className="map-midpoint" data-midpoint={index} cx={(point.x + next.x) / 2 * cell} cy={(point.y + next.y) / 2 * cell} r={3.2 / view.zoom}>
                  <title>Drag to add a point</title></circle>
              })}
              {active.points.map((point, index) => <circle key={'v' + index} className="map-vertex" data-vertex={index} cx={point.x * cell} cy={point.y * cell} r={4.5 / view.zoom}>
                <title>Drag to move this point. Double-click or Alt-click to remove it.</title></circle>)}
            </>}
            {active.type !== 'BED' && handles.map(handle => <rect key={handle} className="map-handle" data-handle={handle}
              x={(active.x + (handle.endsWith('e') ? active.width : 0)) * cell - handleSize / 2}
              y={(active.y + (handle.startsWith('s') ? active.height : 0)) * cell - handleSize / 2} width={handleSize} height={handleSize} />)}
          </>}
        </FloorCanvas>
      </div>
      <aside className="map-details" aria-label="Properties">
        {selected ? <ElementProperties key={selected.id} element={selected} layout={layout} wards={wards} departments={departments}
          name={labelOf(selected) ?? ''} disabled={busy} bedStatus={selected.bedId ? beds.get(selected.bedId)?.status : undefined}
          onChange={values => update(selected.id, values)} onReplace={replace} onRemove={() => remove(selected.id)} onRotate={by => rotate(selected.id, by)}
          onPlaceBed={bedId => placeInRoom(bedId, selected)} unplaced={unplaced.find(group => group.ward.id === selected.wardId)?.beds ?? []}
          onCreateBed={onCreateBed && selected.type === 'ROOM' && selected.wardId ? label => createBed(selected.wardId!, label) : undefined}
          creatingBed={bedAction.busy} />
          : <FloorProperties floor={floor} layout={layout} disabled={busy} onGrid={next => change(layout.elements, next)} />}
        {layer === 'building' && <UnplacedBeds groups={unplaced} disabled={busy} activeBed={tool.kind === 'bed' ? tool.bedId : ''}
          onPick={bedId => { setTool({ kind: 'bed', bedId }); setSelectedId('') }} />}
        {checked && problems.length > 0 && <section aria-label="Problems to fix"><h3>Fix before saving</h3>
          <ul className="map-problems" role="alert">{problems.map((problem, index) => <li key={index}>
            <button type="button" className="link-button" onClick={() => setSelectedId(problem.id)}>{problem.message}</button></li>)}</ul></section>}
      </aside>
    </div>
    <BedLegend><li className="map-legend-note">Status comes from the bed records; it cannot be changed on the map.</li></BedLegend>
  </div>
}

function UnplacedBeds({ groups, disabled, activeBed, onPick }: {
  groups: { ward: InventoryWard; beds: InventoryBed[] }[]; disabled: boolean; activeBed: string; onPick: (bedId: string) => void
}) {
  return <section className="unplaced-beds" aria-labelledby="unplaced-beds">
    <h3 id="unplaced-beds">Unplaced beds</h3>
    {groups.length ? <>
      <p className="field-hint">Drag a bed into a room of its ward, or select it and click the room.</p>
      {groups.map(({ ward, beds }) => <div key={ward.id}><h4>{ward.name}</h4>
        <ul>{beds.map(bed => <li key={bed.id}><button type="button" className="unplaced-bed" draggable disabled={disabled} data-status={bed.status}
          aria-pressed={activeBed === bed.id} aria-label={`Place bed ${bed.label} (${bedStatusLabels[bed.status]})`} title={bedStatusLabels[bed.status]}
          onDragStart={event => { event.dataTransfer.setData('text/plain', bed.id); event.dataTransfer.effectAllowed = 'move' }}
          onClick={() => onPick(bed.id)}>{bed.label}</button></li>)}</ul></div>)}
    </> : <p className="muted">Every active bed is on the map.</p>}
  </section>
}
