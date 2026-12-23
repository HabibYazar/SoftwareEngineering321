import { t } from '../i18n/language'
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { useResource } from '../components/useResource'
import { IconButton } from '../components/ui'
import { Resource, SelectField } from '../sprintWorkflows/ui'
import type { BedStatus } from '../wards/inventory'
import { BedLegend, bedTooltip, FloorCanvas, useViewport, ZoomControls, type CanvasElement, type TooltipContent } from './FloorCanvas'
import { BedDetailsPanel, RoomDetailsPanel, ZoneDetailsPanel } from './MapDetails'
import { categoryLabel, floorTitle, type BedDetails, type FacilityMap, type FacilityService, type Floor, type MapElement } from './model'

export interface MapBehavior {
  /** Öne çıkan yatak durumları; diğer yataklar soluk çizilir. */
  highlight?: readonly BedStatus[]
  /** Yatak seçme ekranında seçilebilir yataklar. Seçilemeyen yatağın ayrıntısı yine açılır. */
  pick?: { bedId: string; canPick: (element: CanvasElement) => boolean; onPick: (element: MapElement) => void }
  /** Yatak ayrıntısının altındaki, ekranın amacına özel eylemler. */
  bedActions?: (element: MapElement) => ReactNode
  /** Yatan hastası görülebilen yatağın eylemi (taburcu). */
  admissionActions?: (bed: BedDetails) => ReactNode
  /** Hasta ve bakım ayrıntılarını okuma yetkisi yoksa yalnızca haritadaki durum gösterilir. */
  detailed?: boolean
}

/** Başka ekranlarda değişen yatak durumları haritaya bu aralıkla, sekme görünürken yansır. */
export const liveRefreshMs = 30_000

function useLiveRevision(revision: number) {
  const [tick, setTick] = useState(0)
  useEffect(() => {
    const timer = window.setInterval(() => { if (document.visibilityState === 'visible') setTick(previous => previous + 1) }, liveRefreshMs)
    const visible = () => { if (document.visibilityState === 'visible') setTick(previous => previous + 1) }
    document.addEventListener('visibilitychange', visible)
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', visible) }
  }, [])
  return revision * 100_000 + tick
}

// Bütün yataklı bakım ekranlarının ortak haritası. Durumlar canlıdır; ekranın amacı `behavior` ile belirlenir.
export function FacilityMapView({ service, revision = 0, wardId = '', onWardChange, behavior = {} }: {
  service: FacilityService; revision?: number; wardId?: string; onWardChange?: (wardId: string) => void; behavior?: MapBehavior
}) {
  const live = useLiveRevision(revision)
  const load = useCallback((signal: AbortSignal) => service.floors(signal), [service])
  const floors = useResource(load, revision)
  const [floorId, setFloorId] = useState('')
  // Yenileme sırasında önceki kat listesi ekranda kalır.
  const list = floors.state.status === 'success' ? floors.state.data : floors.lastSuccess?.data
  if (!list) return <Resource resource={floors} loading={t('Loading the hospital map…')}>{() => null}</Resource>
  const drawn = list.filter(floor => floor.elementCount > 0)
  if (!drawn.length) return <p className="table-empty" role="status">{t('No floor plan has been drawn yet.')}</p>
  const floor = drawn.find(item => item.id === floorId) ?? drawn[0]
  return <FloorView key={floor.id} service={service} floor={floor} floors={drawn} revision={live} wardId={wardId}
    onFloorChange={setFloorId} onWardChange={onWardChange} behavior={behavior} />
}

function FloorView({ service, floor, floors, revision, wardId, onFloorChange, onWardChange, behavior }: {
  service: FacilityService; floor: Floor; floors: Floor[]; revision: number; wardId: string
  onFloorChange: (id: string) => void; onWardChange?: (id: string) => void; behavior: MapBehavior
}) {
  const load = useCallback((signal: AbortSignal) => service.map(floor.id, signal), [service, floor.id])
  const map = useResource(load, revision)
  const [localWard, setLocalWard] = useState(wardId)
  const ward = onWardChange ? wardId : localWard
  const setWard = onWardChange ?? setLocalWard
  const data = map.state.status === 'success' ? map.state.data : map.lastSuccess?.data
  const wards = data ? [...new Map(data.elements.flatMap(element => element.wardId && element.wardName && element.type !== 'SPACE'
    ? [[element.wardId, element.wardName]] as const : [])).entries()].sort((a, b) => a[1].localeCompare(b[1])) : []
  const buildings = [...new Map(floors.map(item => [item.buildingId, item.building])).entries()]

  return <div className="facility-map">
    {map.state.status === 'error' && <Resource resource={map}>{() => null}</Resource>}
    {data ? <FloorMap data={data} revision={revision} service={service} ward={wards.some(([id]) => id === ward) ? ward : ''} behavior={behavior}
      toolbar={<>
        <SelectField label={t('Floor')} value={floor.id} onChange={event => onFloorChange(event.target.value)}>
          {buildings.map(([id, name]) => <optgroup key={id} label={name}>
            {floors.filter(item => item.buildingId === id).map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
          </optgroup>)}
        </SelectField>
        <SelectField label={t('Ward on this floor')} value={wards.some(([id]) => id === ward) ? ward : ''} onChange={event => setWard(event.target.value)}>
          <option value="">{t('All wards')}</option>
          {wards.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
        </SelectField>
      </>} /> : map.state.status === 'loading' && <p className="resource-loading" role="status">{t('Loading the floor plan…')}</p>}
  </div>
}

function FloorMap({ data, service, revision, ward, behavior, toolbar }: {
  data: FacilityMap; service: FacilityService; revision: number; ward: string; behavior: MapBehavior; toolbar: ReactNode
}) {
  const { floor, elements } = data
  const grid = useMemo(() => ({ width: floor.gridWidth, height: floor.gridHeight }), [floor.gridWidth, floor.gridHeight])
  const view = useViewport(grid)
  const [selectedId, setSelectedId] = useState('')
  const [showZones, setShowZones] = useState(true)
  const [showLabels, setShowLabels] = useState(true)
  const { highlight, pick, bedActions, admissionActions, detailed = true } = behavior
  const picked = pick && elements.find(element => element.bedId && element.bedId === pick.bedId)
  const selected = elements.find(element => element.id === selectedId) ?? picked
  const { focus, fit } = view

  // Servis seçilince harita o servise yakınlaşır, seçim kalkınca bütün kat görünür.
  useEffect(() => {
    const area = ward && (elements.find(element => element.type === 'ZONE' && element.wardId === ward)
      ?? elements.find(element => element.type === 'ROOM' && element.wardId === ward))
    if (area) focus(area)
    else fit()
    // Durum yenilemeleri görünümü değiştirmez; yalnızca servis seçimi değiştirir.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ward, focus, fit])

  function select(element: CanvasElement) {
    const target = element as MapElement
    setSelectedId(target.id)
    if (pick && target.type === 'BED' && pick.canPick(target)) pick.onPick(target)
  }
  const roomOf = (element: MapElement) => elements.find(item => item.id === element.roomId && item.type === 'ROOM')
  const tooltip = (element: CanvasElement): TooltipContent | null => {
    const target = element as MapElement
    if (target.type === 'BED') return bedTooltip(target, { label: target.label, room: roomOf(target)?.label, ward: target.wardName })
    if (target.type === 'ROOM') return { title: t('Room {0}', target.label ?? ''), rows: [
      ...(target.wardName ? [[t('Ward'), target.wardName] as [string, string]] : []),
      ...(target.beds && target.beds.total ? [[t('Beds'), t('{0} available of {1}', target.beds.available, target.beds.total)] as [string, string]] : []),
    ] }
    return { title: target.label ?? '', rows: [[t('Category'), categoryLabel(target.type, target.category) ?? '–']] }
  }

  return <>
    <div className="map-toolbar">{toolbar}
      <div className="map-view-toggles" role="group" aria-label={t('Map layers')}>
        <IconButton icon="layers" label={showZones ? t('Hide zones') : t('Show zones')} aria-pressed={showZones} onClick={() => setShowZones(value => !value)} />
        <IconButton icon="tag" label={showLabels ? t('Hide labels') : t('Show labels')} aria-pressed={showLabels} onClick={() => setShowLabels(value => !value)} />
        <ZoomControls view={view} />
      </div>
    </div>
    <div className="map-layout">
      <div className="map-frame">
        <FloorCanvas grid={grid} elements={elements} view={view} label={t('{0} floor plan. Select a bed, room or zone for details.', floorTitle(floor))}
          labelOf={element => element.label} showZones={showZones} showLabels={showLabels} tooltip={tooltip}
          selectedId={selected?.id} isInteractive={element => element.type === 'BED' || element.type === 'ROOM' || element.type === 'ZONE' && showZones} onSelect={select}
          isBlocked={element => !!pick && element.type === 'BED' && !pick.canPick(element)}
          isDimmed={element => !!ward && element.type !== 'SPACE' && !!element.wardId && element.wardId !== ward
            || element.type === 'BED' && !!highlight && !(element.bed?.status && highlight.includes(element.bed.status))} />
      </div>
      <aside className="map-details" aria-label={t('Selection details')} aria-live="polite">
        {!selected ? <p className="muted">{t('Select a bed, room or zone on the map to see its details.')}</p>
          : selected.type === 'ROOM' ? <RoomDetailsPanel room={selected} floor={floor} />
          : selected.type === 'ZONE' ? <ZoneDetailsPanel zone={selected} elements={elements} />
          : selected.type === 'BED' ? <BedDetailsPanel key={selected.id} element={selected} room={roomOf(selected)}
            service={detailed ? service : null} revision={revision} actions={bedActions?.(selected)} admissionActions={admissionActions} />
          : null}
      </aside>
    </div>
    <BedLegend />
  </>
}
