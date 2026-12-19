import { useId, useRef, useState, type FormEvent } from 'react'
import { Button, TextField } from '../components/ui'
import type { Ward } from '../sprintWorkflows/model'
import { bedStatusLabels } from './inventory'

type Item = { type: 'bed'; id: string } | { type: 'room' | 'wall'; id: string; label: string }
const itemKey = (item: Item) => `${item.type}:${item.id}`

export function WardPlan({ ward }: { ward: Ward }) {
  const heading = useId()
  const [layout, setLayout] = useState<Item[]>([])
  const [selected, setSelected] = useState<string>()
  const [zoom, setZoom] = useState(100)
  const [roomName, setRoomName] = useState('')
  const [dragging, setDragging] = useState<string>()
  const [announcement, setAnnouncement] = useState('')
  const markerCount = useRef(0)
  const bedById = new Map(ward.beds.map(bed => [bed.id, bed]))
  const placedBeds = new Set(layout.filter(item => item.type === 'bed').map(item => item.id))
  const items: Item[] = [...layout.filter(item => item.type !== 'bed' || bedById.has(item.id)),
    ...ward.beds.filter(bed => !placedBeds.has(bed.id)).map(bed => ({ type: 'bed' as const, id: bed.id }))]
  const activeIndex = items.findIndex(item => itemKey(item) === selected)
  const active = items[activeIndex]
  const labelOf = (item: Item) => item.type === 'bed' ? bedById.get(item.id)!.label : item.label

  function move(key: string, position: number) {
    const previous = items.findIndex(item => itemKey(item) === key)
    if (previous < 0 || previous === position || position < 0 || position >= items.length) return
    const next = [...items]
    const [item] = next.splice(previous, 1)
    next.splice(position, 0, item)
    setLayout(next)
    setSelected(key)
    setAnnouncement(`${labelOf(item)} moved to position ${position + 1} of ${items.length}.`)
  }

  function annotate(type: 'room' | 'wall', label: string) {
    const item = { id: String(++markerCount.current), type, label }
    setLayout([...items, item])
    setSelected(itemKey(item))
    setAnnouncement(`${label} added to the local layout.`)
  }

  function addRoom(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!roomName.trim()) return
    annotate('room', roomName.trim())
    setRoomName('')
  }

  return <details className="ward-plan">
    <summary>Interactive ward layout</summary>
    <p className="muted">Bed status comes from the ward census. Arrange this local diagram and add your own room and wall markers. Positions and markers clear when you leave the page.</p>
    <div className="admin-heading-row">
      <label htmlFor={heading + '-zoom'}>Zoom {zoom}%</label>
      <input id={heading + '-zoom'} type="range" min={80} max={150} step={10} value={zoom} onChange={event => setZoom(Number(event.target.value))} />
      <Button variant="tertiary" disabled={!layout.length} onClick={() => {
        setLayout([]); setSelected(undefined); setAnnouncement('Local layout reset.')
      }}>Reset local layout</Button>
    </div>
    <div className="ward-plan-scroll" role="region" aria-label={ward.name + ' diagram'} tabIndex={0}>
      <ul className="ward-plan-grid" style={{ minInlineSize: `${zoom * 3}px`, fontSize: `${zoom}%` }}>
        {items.map((item, index) => {
          const key = itemKey(item)
          const bed = item.type === 'bed' ? bedById.get(item.id) : undefined
          return <li key={key} data-kind={item.type} onDragOver={event => { if (dragging) event.preventDefault() }}
            onDrop={event => { event.preventDefault(); if (dragging) move(dragging, index); setDragging(undefined) }}>
            <button type="button" className="button button--secondary ward-plan-item" draggable aria-pressed={key === selected}
              onDragStart={event => { event.dataTransfer.setData('text/plain', key); event.dataTransfer.effectAllowed = 'move'; setDragging(key) }}
              onDragEnd={() => setDragging(undefined)} onClick={() => setSelected(key)}>
              <strong>{labelOf(item)}</strong><span>{bed ? bedStatusLabels[bed.status] : (item.type === 'room' ? 'Room marker' : 'Layout divider')}</span>
            </button>
          </li>
        })}
      </ul>
      {!items.length && <p>No beds or layout markers.</p>}
    </div>
    {active && <div className="admin-actions">
      <span>Selected <strong>{labelOf(active)}</strong></span>
      <Button variant="secondary" disabled={activeIndex === 0} onClick={() => move(itemKey(active), activeIndex - 1)}>Move earlier</Button>
      <Button variant="secondary" disabled={activeIndex === items.length - 1} onClick={() => move(itemKey(active), activeIndex + 1)}>Move later</Button>
      {active.type !== 'bed' && <Button variant="tertiary" onClick={() => {
        setLayout(items.filter(item => itemKey(item) !== selected)); setAnnouncement(`${labelOf(active)} removed.`); setSelected(undefined)
      }}>Remove marker</Button>}
    </div>}
    <p className="muted" role="status">{announcement}</p>
    <form className="admin-filters" onSubmit={addRoom}>
      <TextField label="Room marker name" value={roomName} onChange={event => setRoomName(event.target.value)} maxLength={60} />
      <div className="admin-actions"><Button type="submit" disabled={!roomName.trim()}>Add room marker</Button>
        <Button variant="secondary" onClick={() => annotate('wall', 'Wall')}>Add wall marker</Button></div>
    </form>
  </details>
}
