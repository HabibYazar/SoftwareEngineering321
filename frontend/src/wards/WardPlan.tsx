import { t } from '../i18n'
import { cleanPlan, type Item, type Shape } from './plan'
import { useId, useRef, useState, type FormEvent, type PointerEvent } from 'react'
import { Button, TextField } from '../components/ui'
import type { Ward } from '../sprintWorkflows/model'
import { bedStatusLabels } from './inventory'


function point(event: PointerEvent<SVGSVGElement>) {
  const rect = event.currentTarget.getBoundingClientRect()
  const snap = (distance: number, length: number) => Math.min(100, Math.max(0, Math.round(distance / length * 40) * 2.5))
  return { x: snap(event.clientX - rect.left, rect.width), y: snap(event.clientY - rect.top, rect.height) }
}

const itemKey = (item: Item) => `${item.type}:${item.id}`

export function WardPlan({ ward }: { ward: Ward }) {
  const heading = useId()
  const storageKey = 'hms.plan.v1:' + ward.id
  const dialog = useRef<HTMLDialogElement>(null)
  const [index,setIndex] = useState(0)
  const [editing,setEditing] = useState(false)
  const [saved,setSaved] = useState(() => {
    try { return cleanPlan(JSON.parse(localStorage.getItem(storageKey) || '{}'),ward.beds) }
    catch { return {layout: [],wide: [],shapes: []} }
  })
  const [layout, setLayout] = useState<Item[]>(saved.layout)
  const [selected, setSelected] = useState<string>()
  const [drawing, setDrawing] = useState<'wall' | 'room' | null>(null)
  const [shapes, setShapes] = useState<Shape[]>(saved.shapes)
  const [preview, setPreview] = useState<Shape>()
  const [wide, setWide] = useState<string[]>(saved.wide)
  const [zoom, setZoom] = useState(100)
  const [roomName, setRoomName] = useState('')
  const [dragging, setDragging] = useState<string>()
  const [announcement, setAnnouncement] = useState('')
  const markerCount = useRef(Math.max(0,...saved.layout.map(item=>item.type==='bed'?0:Number(item.id))))
  const bedById = new Map(ward.beds.map(bed => [bed.id, bed]))
  const placedBeds = new Set(layout.filter(item => item.type === 'bed').map(item => item.id))
  const items: Item[] = [...layout.filter(item => item.type !== 'bed' || bedById.has(item.id)),
    ...ward.beds.filter(bed => !placedBeds.has(bed.id)).map(bed => ({ type: 'bed' as const, id: bed.id }))]
  const activeIndex = items.findIndex(item => itemKey(item) === selected)
  const active = items[activeIndex]
  const labelOf = (item: Item) => item.type === 'bed' ? bedById.get(item.id)!.label : t(item.label)

  function move(key: string, position: number) {
    const previous = items.findIndex(item => itemKey(item) === key)
    if (previous < 0 || previous === position || position < 0 || position >= items.length) return
    const next = [...items]
    const [item] = next.splice(previous, 1)
    next.splice(position, 0, item)
    setLayout(next)
    setSelected(key)
    setAnnouncement(`${labelOf(item)} ${t('Position')} ${position + 1} / ${items.length}.`)
  }

  function annotate(type: 'room' | 'wall', label: string) {
    const item = { id: String(++markerCount.current), type, label }
    setLayout([...items, item])
    setSelected(itemKey(item))
    setAnnouncement(`${label} ${t('added.')}`)
  }

  function addRoom(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!roomName.trim()) return
    annotate('room', roomName.trim())
    setRoomName('')
  }

  const canvas = (
    <div className="ward-plan-scroll" role="region" aria-label={ward.name + ' · ' + t('Floor plan')} tabIndex={0}>
      <div className="ward-canvas" style={{ minInlineSize: `${zoom * 3}px`, fontSize: `${zoom}%` }}>
      <ul className="ward-plan-grid">
        {items.map((item, index) => {
          const key = itemKey(item)
          const bed = item.type === 'bed' ? bedById.get(item.id) : undefined
          return <li key={key} data-wide={wide.includes(key)} data-kind={item.type} data-bed={bed?.status} onDragOver={event => { if (dragging) event.preventDefault() }}
            onDrop={event => { event.preventDefault(); if (dragging) move(dragging, index); setDragging(undefined) }}>
            <button type="button" className="button button--secondary ward-plan-item" disabled={!editing} draggable={editing} aria-pressed={key === selected}
              onDragStart={event => { event.dataTransfer.setData('text/plain', key); event.dataTransfer.effectAllowed = 'move'; setDragging(key) }}
              onDragEnd={() => setDragging(undefined)} onClick={() => setSelected(key)}>
              <strong>{labelOf(item)}</strong>{bed?.reason && <small>{bed.reason}</small>}<span>{t(bed ? bedStatusLabels[bed.status] : (item.type === 'room' ? 'Room marker' : 'Layout divider'))}</span>
            </button>
          </li>
        })}
      </ul>
      <svg className="ward-drawing" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"
        style={{ pointerEvents: drawing ? 'auto' : 'none' }}
        onPointerDown={event => {
          if (!drawing || !event.isPrimary || event.button !== 0) return
          event.currentTarget.setPointerCapture(event.pointerId)
          const { x, y } = point(event)
          setPreview({ kind: drawing, x, y, endX: x, endY: y })
        }}
        onPointerMove={event => {
          if (!preview || !event.currentTarget.hasPointerCapture(event.pointerId)) return
          const { x, y } = point(event)
          setPreview({ ...preview, endX: x, endY: y })
        }}
        onPointerCancel={() => setPreview(undefined)}
        onPointerUp={event => {
          if (!preview || !event.currentTarget.hasPointerCapture(event.pointerId)) return
          const { x, y } = point(event)
          const valid = preview.kind === 'room' ? x !== preview.x && y !== preview.y : x !== preview.x || y !== preview.y
          if (valid) setIndex(shapes.length)
          if (valid) setShapes([...shapes, { ...preview, endX: x, endY: y }])
          setPreview(undefined)
          setDrawing(null)
        }}>
        {(preview ? [...shapes, preview] : shapes).map((shape, index) => shape.kind === 'wall'
          ? <line key={index} x1={shape.x} y1={shape.y} x2={shape.endX} y2={shape.endY} />
          : <rect key={index} x={Math.min(shape.x,shape.endX)} y={Math.min(shape.y,shape.endY)}
              width={Math.abs(shape.x-shape.endX)} height={Math.abs(shape.y-shape.endY)} />)}
      </svg>
      </div>
      {!items.length && <p>{t("No beds or layout markers.")}</p>}
    </div>
  )
  const shape = shapes[index]
  function moveDrawing(dx:number, dy:number) {
    const inside = (n:number) => n>=0 && n<=100
    const next = {...shape, x:shape.x+dx, y:shape.y+dy, endX:shape.endX+dx, endY:shape.endY+dy}
    if ([next.x,next.y,next.endX,next.endY].every(inside))
      setShapes(shapes.map((v,i)=>i===index ? next : v))
  }
  function close() {
    dialog.current?.close()
    setDrawing(null); setDragging(undefined); setPreview(undefined); setSelected(undefined)
    setRoomName(''); setEditing(false); setZoom(100); setIndex(0)
  }
  function cancel() {
    setLayout(saved.layout); setShapes(saved.shapes); setWide(saved.wide); setAnnouncement('')
    close()
  }
  function save() {
    try {
      const snapshot = cleanPlan({layout: items, shapes, wide}, ward.beds)
      localStorage.setItem(storageKey, JSON.stringify(snapshot))
      setSaved(snapshot); setLayout(snapshot.layout)
      close()
      setAnnouncement('Floor plan saved in this browser.')
    } catch {
      setAnnouncement('Storage unavailable. Changes were not saved.')
    }
  }
  return <details open className="ward-plan">
    <summary>{t("Floor plan")}</summary>
    <p className="muted">{t("This browser only. Live bed status comes from the ward. Custom marker names are temporary.")}</p>
    <Button onClick={() => { setAnnouncement(''); setEditing(true); dialog.current?.showModal() }}>{t("Edit floor plan")}</Button>
    {!editing && <>{canvas}<p role="status">{t(announcement)}</p></>}
    <dialog ref={dialog} className="plan-dialog" aria-labelledby={heading} onCancel={event=>{event.preventDefault();cancel()}}>
    <div className="admin-heading-row"><h2 id={heading}>{ward.name} · <span>{t("Floor plan")}</span></h2>
      <Button variant="secondary" onClick={cancel}>{t("Cancel")}</Button>
      <Button onClick={save}>{t("Save")}</Button></div>
    <p>{t("Only geometry and bed references are saved on this device.")}</p>
    <div className="admin-heading-row">
      <label htmlFor={heading + '-zoom'}>{t("Zoom")} {zoom}%</label>
      <input id={heading + '-zoom'} type="range" min={80} max={150} step={10} value={zoom} onChange={event => setZoom(Number(event.target.value))} />
      <Button variant="tertiary" disabled={!layout.length && !wide.length && !shapes.length && !drawing} onClick={() => {
        if (!window.confirm(t('Reset this draft?'))) return
        setIndex(0); setDrawing(null); setShapes([]); setPreview(undefined); setWide([]); setLayout([]); setSelected(undefined); setAnnouncement('Local layout reset.')
      }}>{t("Reset local layout")}</Button>
    </div>
    <div className="admin-actions">
      {(['wall', 'room'] as const).map(kind => <Button key={kind} variant="secondary" aria-pressed={drawing === kind}
        onClick={() => setDrawing(drawing === kind ? null : kind)}>{t("Draw")} {t(kind)}</Button>)}
      <Button variant="tertiary" disabled={!shapes.length} onClick={() => {setIndex(0);setShapes(shapes.slice(0,-1))}}>{t("Undo drawing")}</Button>
    </div>
    {drawing && <p role="status">{t("Drag across the plan. For keyboard placement, add a marker below and use the move buttons.")}</p>}
    {editing && canvas}
    {!!shapes.length && <div className="admin-actions">
      <label>{t("Drawing")} <select value={index} onChange={e=>setIndex(Number(e.target.value))}>
        {shapes.map((v,i)=><option key={i} value={i}>{t(v.kind)} {i+1}</option>)}
      </select></label>
      {[[0,-2.5,'↑'],[-2.5,0,'←'],[2.5,0,'→'],[0,2.5,'↓']].map(([dx,dy,arrow])=>
        <Button key={arrow} variant="secondary" aria-label={t('Drawing')+' '+arrow}
          onClick={()=>moveDrawing(Number(dx),Number(dy))}>{arrow}</Button>)}
      {shape && (['x','y','endX','endY'] as const).map(axis=><label key={axis}>{axis} {shape[axis]}%
        <input type="range" min={0} max={100} step={2.5} value={shape[axis]}
          onChange={e=>setShapes(shapes.map((v,i)=>i===index?{...v,[axis]:Number(e.target.value)}:v))}/>
      </label>)}
      <Button variant="secondary" onClick={()=>{setShapes(shapes.filter((_,i)=>i!==index));setIndex(0)}}>{t("Delete drawing")}</Button>
    </div>}
    {active && <div className="admin-actions">
      <span>{t("Selected")} <strong>{labelOf(active)}</strong></span>
      <Button variant="secondary" disabled={activeIndex === 0} onClick={() => move(itemKey(active), activeIndex - 1)}>{t("Move earlier")}</Button>
      <Button variant="secondary" disabled={activeIndex === items.length - 1} onClick={() => move(itemKey(active), activeIndex + 1)}>{t("Move later")}</Button>
      <Button variant="secondary" aria-pressed={wide.includes(itemKey(active))} onClick={() => {
        const key = itemKey(active)
        setWide(wide.includes(key) ? wide.filter(value => value !== key) : [...wide, key])
      }}>{t("Double width")}</Button>
      {active.type !== 'bed' && <Button variant="tertiary" onClick={() => {
        setLayout(items.filter(item => itemKey(item) !== selected)); setAnnouncement(`${labelOf(active)} ${t('removed.')}`); setSelected(undefined)
      }}>{t("Remove marker")}</Button>}
    </div>}
    <p className="muted" role="status">{t(announcement)}</p>
    <form className="admin-filters" onSubmit={addRoom}>
      <TextField label={t("Room marker name")} value={roomName} onChange={event => setRoomName(event.target.value)} maxLength={60} />
      <div className="admin-actions"><Button type="submit" disabled={!roomName.trim()}>{t("Add room marker")}</Button>
        <Button variant="secondary" onClick={() => annotate('wall', 'Wall')}>{t("Add wall marker")}</Button></div>
    </form>
    </dialog>
  </details>
}
