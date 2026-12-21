import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import { t } from '../i18n'
import { useFeedback } from '../components/FeedbackProvider'
import { elapsed } from './elapsed'
import { bedStatusLabels, manualBedStatuses, type BedStatus, type InventoryBed, type ManualBedStatus } from './inventory'
import { elementName, PlanCanvas, StatusSymbol } from './PlanCanvas'
import { align, changePlan, clamp, cleanCode, collisions, doorAt, exportPlan, H, importPlan, inside, kinds, localPlans, resizeCorner, roomTags, rotate,
  slot, snap, suggestPlan, tidyRoom, W, type Element, type Guide, type Kind, type RoomTag } from './spatial'

type Tool = 'select' | 'pan' | Exclude<Kind, 'bed'>
type Corner = 'nw' | 'ne' | 'sw' | 'se'
type Gesture = { x: number; y: number; start: Element[]; id: string; mode: Tool | 'resize'; corner?: Corner; left: number; top: number }
export type PlanWard = { id: string; name: string; active?: boolean; beds: InventoryBed[] }

// Unsaved drawings survive switching wards or pages in this tab. They hold geometry only.
const drafts = new Map<string, Element[]>()
const toolNames: Record<Tool, string> = {
  select: 'Select', room: 'Draw room', area: 'Draw area', wall: 'Draw wall', door: 'Add door', pan: 'Pan',
}
const toolIcons: Record<Tool, string> = {
  select: 'm5 3 14 8-6 2-2 6z', room: 'M4 4h16v16H4z', wall: 'M4 19 20 5', door: 'M6 21V3h10v18M3 21h18m-8-9h.1',
  area: 'M4 4h3m3 0h4m3 0h3v3m0 3v4m0 3v3h-3m-3 0h-4m-3 0H4v-3m0-3v-4m0-3V4',
  pan: 'M12 3v18M3 12h18M12 3 9 6m3-3 3 3m-3 15-3-3m3 3 3-3M3 12l3-3m-3 3 3 3m15-3-3-3m3 3-3 3',
}
const toolOrder = Object.keys(toolNames) as Tool[]
const Glyph = ({ d }: { d: string }) => <svg viewBox="0 0 24 24" aria-hidden="true"><path d={d} /></svg>
const nudges: Record<string, [number, number]> = { ArrowLeft: [-10, 0], ArrowRight: [10, 0], ArrowDown: [0, 10], ArrowUp: [0, -10] }

export function WardPlan({ ward, onStatus, actions, pick, picked, onPick, disabled = false, allowEdit = true, focusBed }: {
  ward: PlanWard; disabled?: boolean; allowEdit?: boolean
  onStatus?: (bed: InventoryBed, status: ManualBedStatus, reason: string) => void
  /** Extra inspector content for the selected bed. */
  actions?: (bed: InventoryBed) => ReactNode
  /** Picker mode: only beds with this status can be chosen. */
  pick?: BedStatus; picked?: string; onPick?: (bed: InventoryBed) => void
  /** Bed to highlight, for example after a search. */
  focusBed?: string
}) {
  const [saved, setSaved] = useState(() => {
    try { return localPlans.read(ward.id, ward.beds) } catch { return null }
  })
  const [stored, setStored] = useState(() => localPlans.has(ward.id))
  const [draft, show] = useState<Element[] | null>(() => allowEdit && !pick ? drafts.get(ward.id) ?? null : null)
  const [chosen, select] = useState(focusBed ?? '')
  const [tool, setTool] = useState<Tool>('select')
  const [zoom, setZoom] = useState(100)
  const [dim, setDim] = useState<BedStatus | ''>('')
  const [guides, setGuides] = useState<Guide[]>([])
  const [ghost, setGhost] = useState<ReturnType<typeof doorAt>>()
  const [message, setMessage] = useState('')
  const [reason, setReason] = useState<string | null>(null)
  const [past, setPast] = useState<Element[][]>([])
  const [future, setFuture] = useState<Element[][]>([])
  const viewport = useRef<HTMLDivElement>(null)
  const drag = useRef<Gesture | null>(null)
  const anchor = useRef<{ x: number; y: number; across: number; down: number } | null>(null)
  const { confirm } = useFeedback()
  useEffect(() => { if (focusBed) select(focusBed) }, [focusBed])

  const selection = pick ? picked ?? '' : chosen
  const beds = new Map(ward.beds.map(b => [b.id, b]))
  const editing = draft !== null
  const plan = (draft ?? saved ?? []).filter(s => s.kind !== 'bed' || beds.has(s.id))
  const active = plan.find(s => s.id === selection)
  const activeBed = beds.get(selection)
  const unplaced = ward.beds.filter(b => !plan.some(s => s.id === b.id))
  const overlap = editing ? collisions(plan) : new Set<string>()
  // Closing the reason form when another bed or status is shown avoids applying it to the wrong bed.
  useEffect(() => setReason(null), [selection, activeBed?.status])

  /** Zoom around the pointer, or around the centre for the buttons and keys. */
  function zoomTo(value: number, clientX?: number, clientY?: number) {
    const view = viewport.current!, box = view.getBoundingClientRect(), next = Math.min(300, Math.max(100, value))
    if (next === zoom) return
    const x = clientX === undefined ? view.clientWidth / 2 : clientX - box.left, y = clientY === undefined ? view.clientHeight / 2 : clientY - box.top
    anchor.current = { x, y, across: (view.scrollLeft + x) / view.scrollWidth, down: (view.scrollTop + y) / view.scrollHeight }
    setZoom(next)
    if (!editing && next === 100) setTool('select')
  }
  useLayoutEffect(() => {
    const view = viewport.current, spot = anchor.current
    anchor.current = null
    if (view && spot) view.scrollTo(spot.across * view.scrollWidth - spot.x, spot.down * view.scrollHeight - spot.y)
  }, [zoom])
  useEffect(() => {
    const view = viewport.current!
    // React attaches passive wheel listeners. This one must stop the browser from zooming the whole page.
    const wheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return
      e.preventDefault()
      zoomTo(zoom + (e.deltaY < 0 ? 25 : -25), e.clientX, e.clientY)
    }
    view.addEventListener('wheel', wheel, { passive: false })
    return () => view.removeEventListener('wheel', wheel)
  })

  function pickTool(next: Tool) {
    setTool(next); setGhost(undefined)
    if (next !== 'select' && next !== 'pan') select('')
  }
  function shortcuts(e: KeyboardEvent<HTMLElement>) {
    if (e.ctrlKey || e.metaKey || e.altKey || (e.target as HTMLElement).closest('input, select, textarea')) return
    if (e.key === '+' || e.key === '-') { e.preventDefault(); zoomTo(zoom + (e.key === '+' ? 25 : -25)) }
    else if (editing && toolOrder[Number(e.key) - 1]) { e.preventDefault(); pickTool(toolOrder[Number(e.key) - 1]) }
  }

  function setDraft(next: Element[] | null) {
    if (next) drafts.set(ward.id, next)
    else drafts.delete(ward.id)
    show(next)
  }
  function commit(next: Element[], before = plan) {
    if (next === before) return
    setPast(items => [...items.slice(-49), before]); setFuture([]); setMessage(''); setDraft(next)
  }
  function undo() {
    const target = past.at(-1)
    if (!target) return
    setPast(past.slice(0, -1)); setFuture([...future, plan]); setDraft(target)
  }
  function redo() {
    const target = future.at(-1)
    if (!target) return
    setFuture(future.slice(0, -1)); setPast([...past, plan]); setDraft(target)
  }
  const patch = (fields: Partial<Element>) => commit(plan.map(s => s === active ? { ...s, ...fields } : s))
  function add(item: Omit<Element, 'id'>) {
    const id = 's' + Date.now()
    commit([...plan, { ...item, id }]); select(id); setTool('select')
  }

  function point(e: PointerEvent<SVGSVGElement>) {
    const box = e.currentTarget.getBoundingClientRect()
    return { x: clamp((e.clientX - box.left) * W / box.width, W), y: clamp((e.clientY - box.top) * H / box.height, H) }
  }
  function choose(id: string) {
    const bed = beds.get(id)
    if (pick) { if (bed?.status === pick && !disabled) onPick?.(bed); return }
    select(bed ? id : '')
  }
  function down(e: PointerEvent<SVGSVGElement>) {
    if (!e.isPrimary || (e.button !== 0 && e.button !== 1)) return
    const target = (e.target as SVGElement).closest<SVGElement>('[data-id]')
    const id = target?.dataset.id ?? ''
    const pan = tool === 'pan' || e.button === 1
    if (!pan && !editing) { choose(id); return }
    const at = point(e)
    if (!pan && tool === 'door') {
      setGhost(undefined)
      add({ kind: 'door', ...(e.altKey ? undefined : doorAt(plan, at.x, at.y)) ?? { x: clamp(snap(at.x - 25), W - 50), y: clamp(snap(at.y - 5), H - 10), w: 50, h: 10 } })
      return
    }
    const corner = target?.dataset.resize as Corner | undefined
    const mode = pan ? 'pan' : tool === 'select' && corner ? 'resize' : tool
    const key = mode === 'room' || mode === 'area' || mode === 'wall' ? 's' + Date.now() : id
    if (!pan) select(key)
    if (!key && mode === 'select') return
    e.preventDefault()
    if (!pan) e.currentTarget.focus({ preventScroll: true })
    e.currentTarget.setPointerCapture(e.pointerId)
    const view = viewport.current!
    drag.current = { ...at, start: plan, id: key, mode, corner, left: view.scrollLeft + e.clientX, top: view.scrollTop + e.clientY }
  }
  function move(e: PointerEvent<SVGSVGElement>) {
    const g = drag.current
    if (!g && editing && tool === 'door') { const at = point(e); setGhost(e.altKey ? undefined : doorAt(plan, at.x, at.y)) }
    if (!g || !e.currentTarget.hasPointerCapture(e.pointerId)) return
    const { x, y } = point(e), dx = x - g.x, dy = y - g.y, { mode, id, start } = g
    if (mode === 'pan') viewport.current?.scrollTo(g.left - e.clientX, g.top - e.clientY)
    else if (mode === 'select') {
      const door = start.find(s => s.id === id && s.kind === 'door')
      // Doors follow walls and turn with them. Everything else aligns with its neighbours.
      const spot = door && !e.altKey ? doorAt(start, door.x + door.w / 2 + dx, door.y + door.h / 2 + dy) : undefined
      if (spot) { setGuides([]); setDraft(start.map(s => s === door ? { ...s, ...spot } : s)); return }
      // Alt turns off alignment for free placement.
      const fit = e.altKey ? { dx, dy, guides: [] } : align(start, id, dx, dy)
      setGuides(fit.guides); setDraft(changePlan(start, id, fit.dx, fit.dy))
    } else if (mode === 'resize') {
      setDraft(start.find(s => s.id === id)?.kind === 'wall' ? changePlan(start, id, snap(dx), snap(dy), true)
        : resizeCorner(start, id, g.corner!, dx, dy))
    } else if (mode === 'wall') {
      // Walls are horizontal or vertical unless Shift is held.
      const w = snap(x) - snap(g.x), h = snap(y) - snap(g.y), across = Math.abs(w) >= Math.abs(h)
      setDraft([...start, { kind: mode, id, x: snap(g.x), y: snap(g.y), w: e.shiftKey || across ? w : 0, h: e.shiftKey || !across ? h : 0 }])
    } else if (mode === 'room' || mode === 'area') {
      const left = snap(Math.min(x, g.x)), top = snap(Math.min(y, g.y))
      setDraft([...start, { kind: mode, id, x: left, y: top, w: snap(Math.max(x, g.x)) - left, h: snap(Math.max(y, g.y)) - top }])
    }
  }
  function finish(cancelled = false) {
    const g = drag.current
    if (!g) return
    drag.current = null
    setGuides([])
    if (g.mode === 'pan') return
    const s = plan.find(v => v.id === g.id)
    const tooSmall = s && (s.kind === 'wall' ? !s.w && !s.h : (s.kind === 'room' || s.kind === 'area') && (s.w < 60 || s.h < 60))
    // A click without movement only selects. It must not add an undo step.
    const same = plan.length === g.start.length && plan.every((v, i) => {
      const old = g.start[i]
      return v.x === old.x && v.y === old.y && v.w === old.w && v.h === old.h
    })
    if (cancelled || !s || tooSmall || same) {
      setDraft(g.start)
      if (!cancelled && g.mode !== 'select' && g.mode !== 'resize') { select(''); setMessage('Drag a larger outline') }
      return
    }
    commit(plan, g.start)
    setTool('select')
  }
  function remove(id: string) {
    commit(plan.filter(s => s.id !== id)); select('')
  }
  function duplicate(item: Element) {
    if (item.kind === 'bed') return
    const { kind, w, h, tag } = item
    add({ kind, w, h, tag, x: clamp(item.x + 20, W - Math.abs(w)), y: clamp(item.y + 20, H - Math.abs(h)) })
  }
  function keys(e: KeyboardEvent<SVGSVGElement>) {
    const id = (e.target as SVGElement).closest<SVGElement>('[data-id]')?.dataset.id
    if ((e.key === 'Enter' || e.key === ' ') && id) { e.preventDefault(); if (editing) select(id); else choose(id); return }
    if (!editing) return
    const target = plan.find(s => s.id === (id ?? selection))
    if (e.ctrlKey || e.metaKey) {
      const letter = e.key.toLowerCase()
      if (!['z', 'y', 'd'].includes(letter)) return
      e.preventDefault()
      if (letter === 'd') { if (target) duplicate(target) }
      else if (letter === 'y' || e.shiftKey) redo()
      else undo()
      return
    }
    if (e.key === 'Escape') { finish(true); setTool('select'); select(''); return }
    if (!target) return
    const shift = nudges[e.key]
    if (e.key !== 'Delete' && e.key.toLowerCase() !== 'r' && !shift) return
    e.preventDefault()
    if (e.key === 'Delete') { remove(target.id); return }
    select(target.id)
    commit(shift ? changePlan(plan, target.id, shift[0], shift[1], e.shiftKey) : rotate(plan, target.id))
  }
  function leave() {
    drag.current = null
    setPast([]); setFuture([]); setDraft(null); select(''); setTool('select'); setGuides([]); setMessage('')
  }
  function cancel() {
    if (JSON.stringify(plan) === JSON.stringify(saved)) { leave(); return }
    confirm({ title: 'Discard floor plan changes?', description: ward.name, action: 'Discard changes', danger: true }, leave)
  }
  function save() {
    try {
      setSaved(localPlans.write(ward.id, plan, ward.beds)); setStored(true)
      leave(); setMessage('Floor plan saved in this browser.')
    } catch { setMessage('Storage unavailable. Changes were not saved.') }
  }
  function download() {
    const link = document.createElement('a')
    link.href = URL.createObjectURL(new Blob([exportPlan(ward.id, plan)], { type: 'application/json' }))
    link.download = 'floor-plan.json'
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 1000)
  }
  async function upload(file?: File) {
    if (!file) return
    try { commit(importPlan(await file.text(), ward.id, ward.beds)); select('') }
    catch { setMessage('This file is not a floor plan for this ward.') }
  }
  function place(bed: InventoryBed) {
    const next = slot(plan, bed.id, active?.kind === 'room' ? active : undefined)
    if (!next) { setMessage('No space here'); return }
    commit([...plan, next]); select(bed.id); setTool('select')
  }

  const members = active && active.kind !== 'bed' ? plan.filter(b => inside(b, active)) : []
  const home = active?.kind === 'bed' ? plan.find(s => s.kind === 'room' && inside(active, s)) : undefined
  const outline = active?.kind === 'room' || active?.kind === 'area'
  const unplacedList = unplaced.length > 0 && <div className="map-inspector"><strong>{t('Unplaced')} · {unplaced.length}</strong>
    <div className="map-row">{unplaced.map(b => <button type="button" key={b.id} aria-pressed={!editing && b.id === selection}
      disabled={!editing && Boolean(pick && b.status !== pick)} onClick={() => editing ? place(b) : choose(b.id)}>
      {editing ? '+ ' : <StatusSymbol status={b.status} />}{b.label}</button>)}</div></div>

  return <section className="map-board" data-editing={editing || undefined} onKeyDown={shortcuts}>
    <div className="map-main">
      {editing && <div className="map-tools" role="toolbar" aria-label={t('Drawing tools')}>
        {toolOrder.map((k, i) => <button type="button" key={k} title={t(toolNames[k]) + ' (' + (i + 1) + ')'} aria-keyshortcuts={String(i + 1)} aria-label={t(toolNames[k])}
          aria-pressed={tool === k} onClick={() => pickTool(k)}><Glyph d={toolIcons[k]} /><span>{t(toolNames[k])}</span></button>)}
        <i />
        <button type="button" title={t('Undo drawing') + ' (Ctrl+Z)'} aria-label={t('Undo drawing')} disabled={!past.length} onClick={undo}>
          <Glyph d="M9 14 4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3" /></button>
        <button type="button" title={t('Redo drawing') + ' (Ctrl+Y)'} aria-label={t('Redo drawing')} disabled={!future.length} onClick={redo}>
          <Glyph d="m15 14 5-5-5-5m5 5H10a6 6 0 0 0 0 12h3" /></button>
      </div>}
      <div className="map-window" ref={viewport}>
        {saved === null && !editing ? <p role="alert">{t('Cannot read local layout')}</p>
          : <PlanCanvas plan={plan} beds={beds} selection={selection} dim={dim} pickable={pick} bad={overlap} guides={guides} ghost={tool === 'door' ? ghost : undefined} target={editing ? home?.id : undefined} editing={editing}
            aria-label={ward.name} data-tool={tool} data-editing={editing} onPointerDown={down} onPointerMove={move} onPointerLeave={() => setGhost(undefined)}
            style={{ width: zoom + '%', touchAction: editing || tool === 'pan' ? 'none' : 'auto' }}
            onPointerUp={() => finish()} onPointerCancel={() => finish(true)} onKeyDown={keys} />}
        {!ward.beds.length && !editing && <p className="map-empty" role="status">{t('No beds allocated to this ward.')}</p>}
      </div>
      <div className="map-foot">
        <div className="map-legend" role="group" aria-label={t('Highlight by status')}>{(Object.keys(bedStatusLabels) as BedStatus[]).map(status =>
          <button type="button" key={status} data-status={status} aria-pressed={dim === status} onClick={() => setDim(dim === status ? '' : status)}>
            <StatusSymbol status={status} />{t(bedStatusLabels[status])} <b>{ward.beds.filter(b => b.status === status).length}</b></button>)}</div>
        <div className="map-zoom">
          {!editing && zoom > 100 && <button type="button" aria-pressed={tool === 'pan'} onClick={() => setTool(tool === 'pan' ? 'select' : 'pan')}>{t('Pan')}</button>}
          <button type="button" aria-label={t('Zoom out')} disabled={zoom <= 100} onClick={() => zoomTo(zoom - 25)}>−</button>
          <button type="button" title={t('Fit to view') + ' · ' + t('Ctrl + wheel zooms')} aria-label={t('Fit to view')} onClick={() => { setZoom(100); setTool('select') }}>{zoom}%</button>
          <button type="button" aria-label={t('Zoom in')} disabled={zoom >= 300} onClick={() => zoomTo(zoom + 25)}>+</button>
        </div>
      </div>
    </div>
    <aside className="map-side" aria-label={t('Details')}>
      {editing ? <>
        <div className="map-row"><button type="button" className="primary" onClick={save}>{t('Save')}</button>
          <button type="button" onClick={cancel}>{t('Cancel')}</button></div>
        {active ? <div className="map-inspector"><strong>{elementName(active, plan, activeBed)}</strong>
          {outline && <>
            <label>{t('Type')}<select value={active.tag ?? ''} onChange={e => patch({ tag: (e.target.value || undefined) as RoomTag | undefined })}>
              <option value="">{t(active.kind === 'room' ? 'Room' : 'Area')}</option>
              {(Object.keys(roomTags) as RoomTag[]).map(k => <option key={k} value={k}>{t(roomTags[k])}</option>)}</select></label>
            <label>{t('Number')}<input value={active.code ?? ''} maxLength={6} onChange={e => patch({ code: cleanCode(e.target.value) || undefined })} /></label>
            <small>{active.w / 20} × {active.h / 20} {t('squares')} · {members.length} {t('beds')}</small>
          </>}
          {home && <small>{elementName(home, plan)}</small>}
          {active.kind === 'bed' && !home && plan.some(s => s.kind === 'room') && <small>{t('This bed is outside every room.')}</small>}
          {overlap.has(active.id) && <small role="alert">{t('This bed overlaps another bed.')}</small>}
          <div className="map-row">
            {(active.kind === 'bed' || active.kind === 'door') && <button type="button" onClick={() => commit(rotate(plan, active.id))}>{t('Rotate')}</button>}
            {active.kind === 'room' && members.length > 1 && <button type="button" onClick={() => {
              const next = tidyRoom(plan, active.id)
              if (next === plan) setMessage('No space here')
              else commit(next)
            }}>{t('Tidy beds')}</button>}
            {active.kind !== 'bed' && <button type="button" onClick={() => duplicate(active)}>{t('Duplicate')}</button>}
            <button type="button" onClick={() => remove(active.id)}>{t('Remove from map')}</button>
          </div></div>
          : tool === 'room' || tool === 'area' || tool === 'wall' ? <div className="map-inspector"><small>{t('Drag on the plan to draw.')}</small>
            <button type="button" onClick={() => add({ kind: tool, x: 260, y: 150, w: 400, h: tool === 'wall' ? 0 : 230 })}>{t('Add at center')}</button></div>
          : <small className="map-hint">{t(tool === 'door' ? 'Click near a wall. The door snaps to it.' : 'Drag to move. Arrows nudge, Shift + arrows resize, R rotates, 1–6 pick a tool.')}</small>}
        {unplacedList}
        <details className="map-more"><summary>{t('Layout options')}</summary><div className="map-row">
          <button type="button" onClick={() => { commit(suggestPlan(ward.beds)); select('') }}>{t('Suggest a layout')}</button>
          <button type="button" onClick={() => { commit(plan.filter(s => s.kind === 'bed')); select('') }}>{t('Clear rooms')}</button>
          <button type="button" onClick={download}>{t('Export')}</button>
          <label className="map-file">{t('Import')}<input type="file" accept="application/json,.json" onChange={e => {
            void upload(e.target.files?.[0]); e.target.value = ''
          }} /></label>
        </div></details>
        <small>{t('Saved in this browser only. Sharing with colleagues needs server support.')}</small>
      </> : <>
        {activeBed ? <div className="map-inspector" data-status={activeBed.status}>
          <strong><StatusSymbol status={activeBed.status} />{activeBed.label}</strong>
          <span>{t(bedStatusLabels[activeBed.status])}{activeBed.statusChangedAt && ' · ' + elapsed(activeBed.statusChangedAt)}</span>
          {home && <small>{elementName(home, plan)}</small>}
          {activeBed.reason && <small>{activeBed.reason}</small>}
          {onStatus && activeBed.status !== 'OCCUPIED' && <div className="map-status" role="group" aria-label={t('Change status')}>
            {manualBedStatuses.filter(s => s !== activeBed.status).map(s => <button type="button" key={s} disabled={disabled}
              onClick={() => { if (s === 'OUT_OF_SERVICE') setReason(''); else onStatus(activeBed, s, '') }}>
              <StatusSymbol status={s} />{t(bedStatusLabels[s])}</button>)}
          </div>}
          {onStatus && reason !== null && <form onSubmit={e => {
            e.preventDefault()
            if (reason.trim()) onStatus(activeBed, 'OUT_OF_SERVICE', reason.trim())
          }}><label>{t('Reason')}<input autoFocus required maxLength={500} value={reason} onChange={e => setReason(e.target.value)} /></label>
            <button type="submit" className="primary" disabled={disabled || !reason.trim()}>{t('Apply')}</button></form>}
          {actions?.(activeBed)}
        </div> : <p className="map-hint">{t(pick ? 'Choose a highlighted bed.' : 'Select a bed on the plan.')}</p>}
        {unplacedList}
        <div className="map-source">
          {allowEdit && !pick && <button type="button" onClick={() => { setMessage(''); select(''); setTool('select'); setDraft(plan) }}>{t('Edit floor plan')}</button>}
          <small>{t(stored ? 'Saved in this browser only. Sharing with colleagues needs server support.' : 'Suggested layout, not a surveyed plan')}</small></div>
      </>}
      {message && <small role="status" className="map-message">{t(message)}</small>}
    </aside>
  </section>
}

/** Ward switcher: a miniature of each plan with its occupancy. */
export function WardTabs({ wards, value, onChange }: { wards: PlanWard[]; value: string; onChange: (id: string) => void }) {
  return <div className="ward-tabs" role="group" aria-label={t('Wards')}>{wards.map(ward => {
    const used = ward.beds.filter(b => b.status === 'OCCUPIED').length, usable = ward.beds.filter(b => b.status !== 'OUT_OF_SERVICE').length
    let plan: Element[] = []
    try { plan = localPlans.read(ward.id, ward.beds) } catch { /* The board reports unreadable layouts. */ }
    const shapes = plan.filter(s => s.kind !== 'wall' && s.kind !== 'door').sort((a, b) => kinds.indexOf(a.kind) - kinds.indexOf(b.kind))
    return <button type="button" key={ward.id} aria-pressed={ward.id === value} onClick={() => onChange(ward.id)}>
      <svg viewBox={`0 0 ${W} ${H}`} aria-hidden="true">{shapes.map(s => <rect key={s.id} data-kind={s.kind}
        data-status={ward.beds.find(b => b.id === s.id)?.status} x={s.x} y={s.y} width={s.w} height={s.h} rx={s.kind === 'bed' ? 12 : 0} />)}</svg>
      <span><strong>{ward.name}</strong>
        <small>{ward.active === false ? t('Closed') + ' · ' : ''}{used}/{usable} {t('occupied')}</small>
        <i><b style={{ width: used / (usable || 1) * 100 + '%' }} /></i></span>
    </button>
  })}</div>
}
