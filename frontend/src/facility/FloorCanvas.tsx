import { t, useLanguage } from '../i18n/language'
import { memo, useCallback, useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode, type SVGProps } from 'react'
import { bedStates } from '../analytics/model'
import { IconButton, iconPath, type IconName } from '../components/ui'
import { bedStatusLabels, type BedStatus } from '../wards/inventory'
import { centroid } from './geometry'
import { inDrawingOrder, type Grid } from './mapLayout'
import { categoryLabel, zoneColors, type MapElement, type MapElementInput, type Point, type ZoneCategory } from './model'
import './facility.css'

export type CanvasElement = (MapElement | MapElementInput) & { bed?: MapElement['bed']; beds?: MapElement['beds']; wardName?: string }
export const cell = 10
export const zoomSteps = [1, 1.25, 1.5, 2, 2.5, 3, 4, 6, 8]
const maxZoom = zoomSteps[zoomSteps.length - 1]

const statusIcons: Record<BedStatus, IconName> = { AVAILABLE: 'check', OCCUPIED: 'staff', CLEANING: 'broom', OUT_OF_SERVICE: 'wrench' }
const statusColors = Object.fromEntries(bedStates.map(state => [state.status, state.color])) as Record<BedStatus, string>

export const zoneColor = (element: { color?: string; category?: string }) => element.color ?? zoneColors[(element.category ?? 'OTHER') as ZoneCategory] ?? zoneColors.OTHER

export function elementName(element: CanvasElement, label = element.label) {
  if (element.type === 'BED') return (element.bed?.status ? t('Bed {0}, {1}', label ?? '', t(bedStatusLabels[element.bed.status])) : t('Bed {0}', label ?? ''))
  const beds = element.beds && element.beds.total > 0 ? t(', {0} of {1} beds available', element.beds.available, element.beds.total) : ''
  const kind = element.type === 'ROOM' ? t('Room') : t(element.type === 'ZONE' ? '{0} zone' : '{0} space', categoryLabel(element.type, element.category) ?? '').trim()
  return kind + ' ' + (label ?? '') + beds
}

const pathOf = (points: Point[]) => 'M' + points.map(point => `${point.x * cell} ${point.y * cell}`).join('L') + 'Z'
/** Açık renkli bölgede koyu, koyu renkli bölgede beyaz yazı (WCAG göreli parlaklık). */
export function readableOn(hex: string) {
  const channels = [1, 3, 5].map(index => parseInt(hex.slice(index, index + 2), 16) / 255).map(value => value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4)
  const luminance = 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2]
  return luminance > 0.3 ? '#111827' : '#ffffff'
}
const truncate = (text: string | undefined, room: number, font: number) => {
  const fits = Math.max(1, Math.floor(room / (font * 0.56)))
  return text && text.length > fits ? text.slice(0, Math.max(1, fits - 1)) + '…' : text
}

// Durum yalnızca renkle verilmez: her yatakta durumun simgesi ve okunur adı da bulunur.
const Shape = memo(function Shape({ element, label, selected, dimmed, blocked, showLabel }: {
  element: CanvasElement; label?: string; selected: boolean; dimmed: boolean; blocked: boolean; showLabel: boolean
}) {
  useLanguage()
  const { type, shape, bed, points } = element
  const x = element.x * cell, y = element.y * cell, width = element.width * cell, height = element.height * cell
  const status = bed?.status
  const style = (type === 'ZONE' ? { '--zone': zoneColor(element) } : status ? { color: statusColors[status] } : undefined) as CSSProperties | undefined
  const body = shape === 'POLYGON' && points ? <path d={pathOf(points)} />
    : shape === 'ELLIPSE' ? <ellipse cx={x + width / 2} cy={y + height / 2} rx={width / 2} ry={height / 2} />
    : <rect x={x} y={y} width={width} height={height} rx={type === 'BED' ? 4 : 2} />
  const common = { className: 'map-shape', 'data-type': type, 'data-category': element.category, 'data-status': status,
    'data-selected': selected || undefined, 'data-dimmed': dimmed || undefined, 'data-blocked': blocked || undefined, style }

  if (type === 'BED') {
    const cx = x + width / 2, cy = y + height / 2
    const rotation = element.rotation ?? 0
    const sideways = rotation % 180 === 90
    const visible = sideways ? { width: height, height: width } : { width, height }
    const font = Math.min(9, visible.width / 3.4)
    const icon = Math.min(visible.width, visible.height) * 0.46
    return <g {...common}>
      <g transform={rotation ? `rotate(${rotation} ${cx} ${cy})` : undefined}>
        {body}
        {/* Yastık başı yatağın yönünü gösterir. */}
        <line className="map-bed-head" x1={x + 3} x2={x + width - 3} y1={y + 5} y2={y + 5} />
      </g>
      {status && <svg x={cx - icon / 2} y={cy - icon / 2 - (showLabel ? font * 0.45 : 0)} width={icon} height={icon} viewBox="0 0 24 24" className="map-bed-icon">
        <path d={iconPath(statusIcons[status])} />
      </svg>}
      {showLabel && <text x={cx} y={cy + visible.height / 2 - 3} textAnchor="middle" fontSize={font}>{truncate(label, visible.width - 2, font)}</text>}
    </g>
  }

  const anchor = shape === 'POLYGON' && points ? centroid(points) : { x: element.x + element.width / 2, y: element.y + element.height / 2 }
  const font = type === 'ZONE' ? 12 : type === 'ROOM' ? 10.5 : 10
  const beds = type === 'ROOM' && element.beds && element.beds.total > 0 ? t('{0}/{1} free', element.beds.available, element.beds.total) : undefined
  const caption = type === 'ZONE' ? categoryLabel(type, element.category) : undefined
  // Oda numarası sol üst köşede durur (çokgende en üstteki sol köşe); yataklar ortada kalır.
  const top = type === 'ROOM' && shape === 'POLYGON' && points
    ? [...points].sort((a, b) => a.y - b.y || a.x - b.x)[0] : undefined
  const corner = type === 'ROOM' && (shape === 'RECTANGLE' || !!top)
  const cx0 = top ? top.x * cell : x, cy0 = top ? top.y * cell : y
  const room = top ? Math.max(...points!.filter(point => Math.abs(point.y - top.y) < 0.01).map(point => point.x)) * cell - cx0 : width
  return <g {...common}>
    {body}
    {showLabel && label && type !== 'ZONE' && (corner
      ? <><text x={cx0 + 5} y={cy0 + font + 3} fontSize={font}>{truncate(label, Math.max(room, 30) - 10, font)}</text>
        {beds && height > 34 && <text className="map-subtext" x={cx0 + 5} y={cy0 + font * 2 + 5} fontSize={8.5}>{beds}</text>}</>
      : <><text x={anchor.x * cell} y={anchor.y * cell + (caption || beds ? -1 : 4)} textAnchor="middle" fontSize={font}>{truncate(label, width - 8, font)}</text>
        {(caption || beds) && height > 30 && <text className="map-subtext" x={anchor.x * cell} y={anchor.y * cell + 10} textAnchor="middle" fontSize={8.5}>{caption ?? beds}</text>}</>)}
  </g>
})

export interface Viewport { zoom: number; x: number; y: number }

export function useViewport(grid: Grid) {
  const [view, setView] = useState<Viewport>({ zoom: 1, x: 0, y: 0 })
  const width = grid.width * cell
  const height = grid.height * cell
  const place = useCallback((next: Viewport): Viewport => {
    const zoom = Math.max(1, Math.min(maxZoom, next.zoom))
    return { zoom, x: Math.max(0, Math.min(width - width / zoom, next.x)), y: Math.max(0, Math.min(height - height / zoom, next.y)) }
  }, [width, height])
  // Yakınlaştırma, verilen noktanın (yoksa görünen merkezin) yerini korur.
  const zoomTo = useCallback((zoom: number, at?: Point) => setView(previous => {
    const next = Math.max(1, Math.min(maxZoom, zoom))
    const point = at ?? { x: previous.x + width / previous.zoom / 2, y: previous.y + height / previous.zoom / 2 }
    const ratio = previous.zoom / next
    return place({ zoom: next, x: point.x - (point.x - previous.x) * ratio, y: point.y - (point.y - previous.y) * ratio })
  }), [place, width, height])
  const pan = useCallback((dx: number, dy: number) => setView(previous => place({ ...previous, x: previous.x + dx, y: previous.y + dy })), [place])
  const fit = useCallback(() => setView({ zoom: 1, x: 0, y: 0 }), [])
  /** Bir alanı görünür bölgeye getirir (servis seçimi). */
  const focus = useCallback((box: { x: number; y: number; width: number; height: number }) => {
    const zoom = Math.min(4, 0.92 * Math.min(width / (box.width * cell), height / (box.height * cell)))
    setView(place({ zoom, x: (box.x + box.width / 2) * cell - width / Math.max(1, zoom) / 2, y: (box.y + box.height / 2) * cell - height / Math.max(1, zoom) / 2 }))
  }, [place, width, height])
  const placed = place(view)
  return { ...placed, viewBox: [placed.x, placed.y, width / placed.zoom, height / placed.zoom].join(' '), zoomTo, pan, fit, focus }
}

export function ZoomControls({ view }: { view: ReturnType<typeof useViewport> }) {
  const next = zoomSteps.find(step => step > view.zoom + 0.01)
  const previous = [...zoomSteps].reverse().find(step => step < view.zoom - 0.01)
  return <div className="map-zoom" role="group" aria-label={t('Zoom')}>
    <IconButton icon="minus" label={t('Zoom out')} disabled={previous === undefined} onClick={() => view.zoomTo(previous!)} />
    <span aria-live="polite">{t('{0}%', Math.round(view.zoom * 100))}</span>
    <IconButton icon="plus" label={t('Zoom in')} disabled={next === undefined} onClick={() => view.zoomTo(next!)} />
    <IconButton icon="expand" label={t('Fit to screen')} disabled={view.zoom === 1} onClick={view.fit} />
  </div>
}

/** İmlecin SVG koordinatı; görünüm oranı ve kaydırma tarayıcının dönüşüm matrisinden gelir. */
export function pointOf(svg: SVGSVGElement, clientX: number, clientY: number) {
  const matrix = svg.getScreenCTM()
  if (!matrix) return { x: 0, y: 0 }
  const point = new DOMPoint(clientX, clientY).matrixTransform(matrix.inverse())
  return { x: point.x, y: point.y }
}

export interface TooltipContent { title: string; rows: [string, ReactNode][] }

// Ortak harita yüzeyi. Görüntüleme ekranları ve düzenleyici aynı çizimi kullanır; davranış çağırandan gelir.
export function FloorCanvas({ grid, elements, view, label, labelOf, selectedId, isDimmed, isBlocked, isInteractive, onSelect, panning = true, showGrid = false,
  showZones = true, showLabels = true, zonesOnTop = false, wheelZoom = false, tooltip, svgProps, children }: {
  grid: Grid; elements: CanvasElement[]; view: ReturnType<typeof useViewport>; label: string; labelOf: (element: CanvasElement) => string | undefined
  selectedId?: string; isDimmed?: (element: CanvasElement) => boolean; isBlocked?: (element: CanvasElement) => boolean
  isInteractive: (element: CanvasElement) => boolean; onSelect?: (element: CanvasElement) => void; panning?: boolean; showGrid?: boolean
  showZones?: boolean; showLabels?: boolean; zonesOnTop?: boolean
  /** Düzenleyicide tekerlek doğrudan yakınlaştırır; görüntülemede Ctrl + tekerlek (sayfa kaydırması korunur). */
  wheelZoom?: boolean
  tooltip?: (element: CanvasElement) => TooltipContent | null
  svgProps?: SVGProps<SVGSVGElement>; children?: ReactNode
}) {
  const svg = useRef<SVGSVGElement>(null)
  const frame = useRef<HTMLDivElement>(null)
  const drag = useRef<{ x: number; y: number; moved: boolean } | null>(null)
  const space = useRef(false)
  const [hover, setHover] = useState<{ id: string; x: number; y: number } | null>(null)
  const [grabbing, setGrabbing] = useState(false)
  const { pan, zoomTo, zoom } = view

  useEffect(() => {
    const element = svg.current
    if (!element) return
    const wheel = (event: WheelEvent) => {
      if (!wheelZoom && !event.ctrlKey && !event.metaKey) return
      // En uzak görünümde aşağı kaydırma sayfayı kaydırır; harita sayfayı kilitlemez.
      if (event.deltaY > 0 && zoom <= 1.001 && !event.ctrlKey && !event.metaKey) return
      event.preventDefault()
      zoomTo(zoom * (event.deltaY < 0 ? 1.15 : 1 / 1.15), pointOf(element, event.clientX, event.clientY))
    }
    element.addEventListener('wheel', wheel, { passive: false })
    return () => element.removeEventListener('wheel', wheel)
  }, [zoom, zoomTo, wheelZoom])

  // Boşluk tuşu basılıyken sürükleme her araçta kaydırır (tasarım araçlarındaki alışkanlık).
  useEffect(() => {
    const down = (event: globalThis.KeyboardEvent) => {
      if (event.code === 'Space' && !(event.target as Element).closest?.('input, textarea, select, button')) space.current = true
    }
    const up = (event: globalThis.KeyboardEvent) => { if (event.code === 'Space') space.current = false }
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    return () => { window.removeEventListener('keydown', down); window.removeEventListener('keyup', up) }
  }, [])

  function pointerDown(event: PointerEvent<SVGSVGElement>) {
    const panGesture = event.button === 1 || event.button === 0 && (space.current || panning && zoom > 1)
    if (!panGesture) { svgProps?.onPointerDown?.(event); return }
    event.preventDefault()
    drag.current = { x: event.clientX, y: event.clientY, moved: false }
  }
  function pointerMove(event: PointerEvent<SVGSVGElement>) {
    const start = drag.current
    if (!start || !svg.current) { svgProps?.onPointerMove?.(event); return }
    if (!start.moved && Math.hypot(event.clientX - start.x, event.clientY - start.y) < 4) return
    if (!start.moved) { event.currentTarget.setPointerCapture(event.pointerId); setGrabbing(true); setHover(null) }
    const from = pointOf(svg.current, start.x, start.y)
    const to = pointOf(svg.current, event.clientX, event.clientY)
    drag.current = { x: event.clientX, y: event.clientY, moved: true }
    pan(from.x - to.x, from.y - to.y)
  }
  function pointerUp(event: PointerEvent<SVGSVGElement>) {
    if (drag.current) {
      const moved = drag.current.moved
      drag.current = null
      setGrabbing(false)
      // Kaydırma sürüklemesi bir tıklama sayılmaz.
      if (moved) return
    }
    svgProps?.onPointerUp?.(event)
  }
  function keyDown(event: KeyboardEvent<SVGSVGElement>) {
    if (event.key === '+' || event.key === '=') zoomTo(zoom * 1.25)
    else if (event.key === '-') zoomTo(zoom / 1.25)
    else if (event.key === '0') view.fit()
    else if (event.target === event.currentTarget && event.key.startsWith('Arrow') && zoom > 1) {
      const amount = 40 / zoom
      pan(event.key === 'ArrowRight' ? amount : event.key === 'ArrowLeft' ? -amount : 0, event.key === 'ArrowDown' ? amount : event.key === 'ArrowUp' ? -amount : 0)
    } else { svgProps?.onKeyDown?.(event); return }
    event.preventDefault()
  }
  function track(event: PointerEvent<SVGElement>, element: CanvasElement) {
    if (!tooltip || drag.current?.moved || event.buttons) return
    const area = frame.current?.getBoundingClientRect()
    if (area) setHover({ id: element.id, x: event.clientX - area.left, y: event.clientY - area.top })
  }

  const visible = showZones ? elements : elements.filter(element => element.type !== 'ZONE')
  const ordered = inDrawingOrder(visible, zonesOnTop)
  const hovered = hover && elements.find(element => element.id === hover.id)
  const tip = hovered && tooltip?.(hovered)
  const { onPointerDown: _down, onPointerMove: _move, onPointerUp: _up, onKeyDown: _key, onPointerCancel: _cancel, ...rest } = svgProps ?? {}
  return <div className="floor-canvas-frame" ref={frame}>
    <svg ref={svg} className="floor-canvas" viewBox={view.viewBox} role="group" aria-label={label} tabIndex={0}
      data-panning={panning && zoom > 1 || undefined} data-grabbing={grabbing || undefined}
      style={{ aspectRatio: grid.width + ' / ' + grid.height }} onPointerDown={pointerDown} onPointerMove={pointerMove}
      onPointerUp={pointerUp} onPointerCancel={event => { drag.current = null; setGrabbing(false); svgProps?.onPointerCancel?.(event) }}
      onPointerLeave={() => setHover(null)} onKeyDown={keyDown} onAuxClick={event => event.preventDefault()} {...rest}>
      {showGrid && <defs>
        <pattern id="floor-grid" width={cell} height={cell} patternUnits="userSpaceOnUse">
          <path d={`M${cell} 0H0V${cell}`} fill="none" className="map-grid-line" />
        </pattern>
        <pattern id="floor-grid-major" width={cell * 5} height={cell * 5} patternUnits="userSpaceOnUse">
          <path d={`M${cell * 5} 0H0V${cell * 5}`} fill="none" className="map-grid-line map-grid-major" />
        </pattern>
      </defs>}
      <rect className="map-floor" width={grid.width * cell} height={grid.height * cell} />
      {showGrid && <>
        <rect width={grid.width * cell} height={grid.height * cell} fill="url(#floor-grid)" pointerEvents="none" />
        <rect width={grid.width * cell} height={grid.height * cell} fill="url(#floor-grid-major)" pointerEvents="none" />
      </>}
      {ordered.map(element => {
        const text = labelOf(element)
        const interactive = isInteractive(element)
        const shape = <Shape element={element} label={text} selected={element.id === selectedId} dimmed={isDimmed?.(element) ?? false}
          blocked={isBlocked?.(element) ?? false} showLabel={showLabels} />
        if (!interactive) return <g key={element.id} className="map-static" aria-hidden="true" data-id={element.id} data-kind={element.type}
          onPointerMove={event => track(event, element)} onPointerLeave={() => setHover(null)}>{shape}</g>
        const select = () => onSelect?.(element)
        return <g key={element.id} className="map-interactive" data-id={element.id} data-kind={element.type} role="button" tabIndex={0}
          aria-label={elementName(element, text)} aria-pressed={element.id === selectedId} onClick={select}
          onPointerMove={event => track(event, element)} onPointerLeave={() => setHover(null)}
          onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); select() } }}>{shape}</g>
      })}
      {/* Bölge adları, oda ve yatakların üstünde ayrı bir katmanda yüzer. */}
      {showLabels && ordered.filter(element => element.type === 'ZONE').map(element => {
        const text = labelOf(element)
        if (!text) return null
        // Dikdörtgen bölgede ad, sınırın sol üstünde bir sekme olarak durur; çokgende ağırlık merkezindedir.
        const polygon = element.shape === 'POLYGON' && element.points
        const font = 11
        const shown = truncate(text, Math.max(40, (polygon ? element.width : element.width - 2) * cell - 12), font) ?? ''
        const width = shown.length * font * 0.6 + 12
        const at = polygon ? { x: centroid(element.points!).x * cell - width / 2, y: centroid(element.points!).y * cell - 8 }
          : element.shape === 'ELLIPSE' ? { x: (element.x + element.width / 2) * cell - width / 2, y: element.y * cell - 8 }
          : { x: element.x * cell + 8, y: Math.max(0, element.y * cell - 8) }
        return <g key={'label-' + element.id} className="map-zone-label" style={{ '--zone': zoneColor(element) } as CSSProperties}
          data-dimmed={isDimmed?.(element) || undefined} aria-hidden="true">
          <title>{categoryLabel(element.type, element.category) ? text + ' · ' + categoryLabel(element.type, element.category) : text}</title>
          <rect x={at.x} y={at.y} width={width} height={16} rx={8} />
          <text x={at.x + width / 2} y={at.y + 11.5} textAnchor="middle" fontSize={font} fill={readableOn(zoneColor(element))}>{shown}</text>
        </g>
      })}
      {children}
    </svg>
    {tip && hover && <div className="map-tooltip" role="status" style={{
      left: Math.min(hover.x + 14, (frame.current?.clientWidth ?? 0) - 220), top: Math.max(4, hover.y - 10) }}>
      <strong>{tip.title}</strong>
      {tip.rows.length > 0 && <dl>{tip.rows.map(([key, value]) => <div key={key}><dt>{key}</dt><dd>{value}</dd></div>)}</dl>}
    </div>}
  </div>
}

export function BedLegend({ statuses = bedStates.map(state => state.status), children }: { statuses?: readonly BedStatus[]; children?: ReactNode }) {
  return <ul className="map-legend" aria-label={t('Bed status colors')}>
    {bedStates.filter(state => statuses.includes(state.status)).map(state => <li key={state.status} style={{ color: state.color }}>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d={iconPath(statusIcons[state.status])} /></svg><span>{t(state.label)}</span>
    </li>)}
    {children}
  </ul>
}

/** Haritada yatak için durum ipucu: oda, servis ve durum (görüntüleme ve düzenleme aynı içeriği gösterir). */
export function bedTooltip(element: CanvasElement, names: { label?: string; room?: string; ward?: string }): TooltipContent {
  const status = element.bed?.status
  return { title: t('Bed {0}', names.label ?? ''), rows: [
    ...(status ? [[t('Status'), <span key="s" className="map-tooltip-status" style={{ '--swatch': statusColors[status] } as CSSProperties}>{t(bedStatusLabels[status])}</span>] as [string, ReactNode]] : []),
    ...(names.room ? [[t('Room'), names.room] as [string, ReactNode]] : []),
    ...(names.ward ? [[t('Ward'), names.ward] as [string, ReactNode]] : []),
  ] }
}
