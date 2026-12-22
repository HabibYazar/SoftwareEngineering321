import { useState, type FormEvent } from 'react'
import { Button, Icon, IconButton, TextField } from '../components/ui'
import { SelectField } from '../sprintWorkflows/ui'
import type { BedStatus, InventoryBed, InventoryWard } from '../wards/inventory'
import { zoneColor } from './FloorCanvas'
import { polygonArea } from './geometry'
import { BedStatusLabel } from './MapDetails'
import { fitBox, gridLimits, roomOf, roomsInZone, toPolygon, type Grid, type Layout } from './mapLayout'
import { elementLabels, floorTitle, spaceCategories, spaceCategoryLabels, zoneCategories, zoneCategoryLabels, type Floor, type MapElementInput } from './model'

// Alan, yazarken değil odaktan çıkınca veya Enter ile uygulanır; geri alma geçmişinde tek adım olur.
function CommitField({ label, value, type, maxLength, min, max, disabled, hint, onCommit }: {
  label: string; value: string; type?: 'number'; maxLength?: number; min?: number; max?: number; disabled: boolean; hint?: string; onCommit: (value: string) => void
}) {
  const [draft, setDraft] = useState({ value, text: value })
  if (draft.value !== value) setDraft({ value, text: value })
  const apply = () => { if (draft.text !== value) { onCommit(draft.text); setDraft({ value, text: value }) } }
  return <TextField label={label} type={type} value={draft.text} maxLength={maxLength} min={min} max={max} disabled={disabled} autoComplete="off" hint={hint}
    onChange={event => setDraft({ value, text: event.target.value })} onBlur={apply}
    onKeyDown={event => { if (event.key === 'Enter') apply() }} />
}

const area = (element: MapElementInput) => element.points ? polygonArea(element.points) : element.shape === 'ELLIPSE'
  ? Math.PI * element.width * element.height / 4 : element.width * element.height

export function ElementProperties({ element, layout, wards, departments, name, disabled, unplaced, bedStatus, creatingBed, onChange, onReplace, onRemove,
  onRotate, onPlaceBed, onCreateBed }: {
  element: MapElementInput; layout: Layout; wards: InventoryWard[]; departments: { id: string; name: string }[]; name: string; disabled: boolean
  unplaced: InventoryBed[]; bedStatus?: BedStatus; creatingBed: boolean
  onChange: (values: Partial<MapElementInput>) => void; onReplace: (element: MapElementInput) => void; onRemove: () => void
  onRotate: (by: number) => void; onPlaceBed: (bedId: string) => void; onCreateBed?: (label: string) => void
}) {
  const { type } = element
  const room = type === 'BED' ? roomOf(layout.elements, element) : undefined
  const roomBeds = type === 'ROOM' ? layout.elements.filter(item => item.type === 'BED' && roomOf(layout.elements, item)?.id === element.id) : []
  const zoneRooms = type === 'ZONE' ? roomsInZone(layout.elements, element) : []
  const resize = (key: 'x' | 'y' | 'width' | 'height') => (text: string) => {
    const value = Number(text)
    if (text.trim() && Number.isFinite(value)) onChange(fitBox({ x: element.x, y: element.y, width: element.width, height: element.height, [key]: value }, layout.grid))
  }
  const category = (value: string) => {
    if (type === 'ZONE' && value === 'WARD') onChange({ category: value, departmentId: undefined })
    else if (type === 'ZONE' && value === 'DEPARTMENT') onChange({ category: value, wardId: undefined })
    else onChange({ category: value })
  }

  return <div className="map-properties">
    <h3>{type === 'BED' ? 'Bed ' + name : type === 'ROOM' ? 'Room ' + (element.label ?? '') : name || elementLabels[type]}
      <small>{type === 'ZONE' ? 'Logical zone' : type === 'SPACE' ? 'Physical space' : type === 'ROOM' ? 'Physical room' : 'Database bed'}</small></h3>
    {type === 'BED' ? <>
      <dl className="detail-list">
        <dt>Status</dt><dd>{bedStatus ? <BedStatusLabel status={bedStatus} /> : '–'}</dd>
        <dt>Ward</dt><dd>{wards.find(ward => ward.id === element.wardId)?.name ?? '–'}</dd>
        <dt>Room</dt><dd>{room ? room.label || 'Room without a number' : 'Not in a room'}</dd>
        <dt>Rotation</dt><dd>{element.rotation ?? 0}°</dd>
      </dl>
      <div className="map-inline-actions">
        <IconButton icon="rotate" label="Rotate 90° counter-clockwise ([)" className="map-rotate-left" disabled={disabled} onClick={() => onRotate(-90)} />
        <IconButton icon="rotate" label="Rotate 90° clockwise (])" disabled={disabled} onClick={() => onRotate(90)} />
        <span className="field-hint">Status, ward and admission come from the bed record and are not changed here.</span>
      </div>
    </> : <CommitField label={type === 'ROOM' ? 'Room number' : type === 'ZONE' && (element.wardId || element.departmentId) ? 'Name (optional)' : 'Name'}
      value={element.label ?? ''} maxLength={type === 'ROOM' ? 40 : 80} disabled={disabled} onCommit={text => onChange({ label: text.trim() || undefined })} />}

    {type === 'ZONE' && <>
      <SelectField label="Category" value={element.category ?? ''} disabled={disabled} onChange={event => category(event.target.value)}>
        {zoneCategories.map(item => <option key={item} value={item}>{zoneCategoryLabels[item]}</option>)}
      </SelectField>
      {element.category !== 'DEPARTMENT' && <SelectField label={element.category === 'WARD' ? 'Ward' : 'Linked ward (optional)'} value={element.wardId ?? ''} disabled={disabled}
        onChange={event => onChange({ wardId: event.target.value || undefined, ...(event.target.value ? { departmentId: undefined } : {}) })}>
        <option value="">{element.category === 'WARD' ? 'Select a ward' : 'None'}</option>
        {wards.map(ward => <option key={ward.id} value={ward.id}>{ward.name}{ward.active ? '' : ' (closed)'}</option>)}
      </SelectField>}
      {element.category !== 'WARD' && <SelectField label={element.category === 'DEPARTMENT' ? 'Department' : 'Linked department (optional)'} value={element.departmentId ?? ''}
        disabled={disabled} onChange={event => onChange({ departmentId: event.target.value || undefined, ...(event.target.value ? { wardId: undefined } : {}) })}>
        <option value="">{element.category === 'DEPARTMENT' ? 'Select a department' : 'None'}</option>
        {departments.map(department => <option key={department.id} value={department.id}>{department.name}</option>)}
      </SelectField>}
      <label className="map-color">
        <span>Colour</span>
        <input type="color" value={zoneColor(element)} disabled={disabled} onChange={event => onChange({ color: event.target.value.toLowerCase() })} />
        {element.color && <button type="button" className="link-button" disabled={disabled} onClick={() => onChange({ color: undefined })}>Use category colour</button>}
      </label>
      <p className="muted">{zoneRooms.length ? `Contains ${zoneRooms.length} ${zoneRooms.length === 1 ? 'room' : 'rooms'}: ${zoneRooms.map(item => item.label ?? '?').slice(0, 8).join(', ')}${zoneRooms.length > 8 ? '…' : ''}.`
        : 'No rooms inside this zone.'} A zone never changes the rooms or beds it covers.</p>
    </>}
    {type === 'SPACE' && <SelectField label="Kind of space" value={element.category ?? ''} disabled={disabled} onChange={event => category(event.target.value)}>
      {spaceCategories.map(item => <option key={item} value={item}>{spaceCategoryLabels[item]}</option>)}
    </SelectField>}
    {type === 'ROOM' && <SelectField label="Ward" value={element.wardId ?? ''} disabled={disabled}
      onChange={event => onChange({ wardId: event.target.value || undefined })}>
      <option value="">Select a ward</option>
      {wards.map(ward => <option key={ward.id} value={ward.id}>{ward.name}{ward.active ? '' : ' (closed)'}</option>)}
    </SelectField>}

    {type !== 'BED' && <>
      {element.shape !== 'POLYGON' ? <div className="map-size">
        <CommitField label="X" type="number" value={String(element.x)} min={0} disabled={disabled} onCommit={resize('x')} />
        <CommitField label="Y" type="number" value={String(element.y)} min={0} disabled={disabled} onCommit={resize('y')} />
        <CommitField label="W" type="number" value={String(element.width)} min={2} disabled={disabled} onCommit={resize('width')} />
        <CommitField label="H" type="number" value={String(element.height)} min={2} disabled={disabled} onCommit={resize('height')} />
      </div> : <p className="muted">{element.points?.length} corners · {Math.round(area(element) * 10) / 10} grid units²</p>}
      <div className="map-inline-actions">
        {element.shape !== 'POLYGON' && <Button variant="secondary" className="button--compact" disabled={disabled} onClick={() => onReplace(toPolygon(element))}>
          <Icon name="polygon" /> Edit corners</Button>}
        {element.shape === 'RECTANGLE' && <Button variant="tertiary" className="button--compact" disabled={disabled} onClick={() => onChange({ shape: 'ELLIPSE' })}>Ellipse</Button>}
        {element.shape === 'ELLIPSE' && <Button variant="tertiary" className="button--compact" disabled={disabled} onClick={() => onChange({ shape: 'RECTANGLE' })}>Rectangle</Button>}
      </div>
    </>}

    {type === 'ROOM' && <>
      <p className="muted">{roomBeds.length} {roomBeds.length === 1 ? 'bed' : 'beds'} in this room.</p>
      {unplaced.length > 0 && <SelectField label="Place an existing bed here" value="" disabled={disabled}
        onChange={event => { if (event.target.value) onPlaceBed(event.target.value) }}>
        <option value="">Select an unplaced bed</option>{unplaced.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
      </SelectField>}
      {onCreateBed && <NewBedForm disabled={disabled || creatingBed} busy={creatingBed} onCreate={onCreateBed} />}
    </>}
    <Button variant="danger" className="button--compact" disabled={disabled} onClick={onRemove}><Icon name="trash" /> {type === 'BED' ? 'Remove from map' : 'Delete'}</Button>
  </div>
}

/** Yeni yatak servis ve yatak yönetiminin yetkili akışıyla oluşturulur, ardından yerleştirilir. */
function NewBedForm({ disabled, busy, onCreate }: { disabled: boolean; busy: boolean; onCreate: (label: string) => void }) {
  const [label, setLabel] = useState('')
  function submit(event: FormEvent) {
    event.preventDefault()
    if (label.trim()) { onCreate(label.trim()); setLabel('') }
  }
  return <form className="map-new-bed" onSubmit={submit}>
    <TextField label="New bed label" value={label} maxLength={40} disabled={disabled} autoComplete="off" onChange={event => setLabel(event.target.value)}
      hint="Creates the bed record in this room’s ward." />
    <Button type="submit" variant="secondary" className="button--compact" disabled={disabled || !label.trim()} loading={busy}><Icon name="plus" /> Create bed</Button>
  </form>
}

export function FloorProperties({ floor, layout, disabled, onGrid }: { floor: Floor; layout: Layout; disabled: boolean; onGrid: (grid: Grid) => void }) {
  const { grid, elements } = layout
  // Kat, üzerindeki öğelerin sığdığı boyuttan küçültülemez.
  const used = { width: Math.max(gridLimits.width.min, ...elements.map(element => Math.ceil(element.x + element.width))),
    height: Math.max(gridLimits.height.min, ...elements.map(element => Math.ceil(element.y + element.height))) }
  const apply = (key: keyof Grid) => (text: string) => {
    const value = Math.round(Number(text))
    if (text.trim() && Number.isFinite(value)) onGrid({ ...grid, [key]: Math.max(used[key], Math.min(gridLimits[key].max, value)) })
  }
  const count = (type: MapElementInput['type']) => elements.filter(element => element.type === type).length
  return <div className="map-properties">
    <h3>{floorTitle(floor)}<small>Level {floor.level}</small></h3>
    <dl className="detail-list"><dt>Zones</dt><dd>{count('ZONE')}</dd><dt>Rooms</dt><dd>{count('ROOM')}</dd><dt>Spaces</dt><dd>{count('SPACE')}</dd>
      <dt>Beds</dt><dd>{count('BED')}</dd></dl>
    <div className="map-size map-size--two">
      <CommitField label="Width" type="number" value={String(grid.width)} min={used.width} max={gridLimits.width.max} disabled={disabled} onCommit={apply('width')} />
      <CommitField label="Height" type="number" value={String(grid.height)} min={used.height} max={gridLimits.height.max} disabled={disabled} onCommit={apply('height')} />
    </div>
    <p className="field-hint">Floor size in grid units. Select an element to edit it.</p>
  </div>
}
