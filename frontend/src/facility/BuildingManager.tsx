import { useState, type FormEvent } from 'react'
import { Dialog } from '../components/Dialog'
import { useFeedback } from '../components/FeedbackProvider'
import { Alert, Button, Icon, IconButton, TextField } from '../components/ui'
import { useAction } from '../sprintWorkflows/ui'
import type { FloorDraft } from './FloorDialog'
import type { Building, FacilityService, Floor } from './model'

// Bina ve kat yönetimi: bina ekleme, yeniden adlandırma, sıralama ve silme; katları açma, düzenleme, kopyalama ve silme.
export function BuildingManager({ service, buildings, floors, onClose, onChanged, onOpenFloor, onFloorDialog }: {
  service: FacilityService; buildings: Building[]; floors: Floor[]; onClose: () => void; onChanged: () => void
  onOpenFloor: (floorId: string) => void; onFloorDialog: (draft: FloorDraft) => void
}) {
  const [order, setOrder] = useState(buildings)
  if (order.length !== buildings.length || order.some(item => !buildings.find(building => building.id === item.id && building.version === item.version
    && building.name === item.name && building.floorCount === item.floorCount))) {
    // Sunucudan yeni liste geldi (ekleme, ad değişikliği, sıralama).
    setOrder(buildings)
  }
  const [name, setName] = useState('')
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null)
  const action = useAction()
  const { confirm } = useFeedback()
  const nextLevel = (buildingId: string) => {
    const levels = floors.filter(floor => floor.buildingId === buildingId).map(floor => floor.level)
    return levels.length ? Math.max(...levels) + 1 : 0
  }

  function add(event: FormEvent) {
    event.preventDefault()
    if (!name.trim()) return
    void action.run(signal => service.createBuilding(name.trim(), signal), building => { setName(''); onChanged(); return building.name + ' added.' })
  }
  function rename(event: FormEvent, building: Building) {
    event.preventDefault()
    if (!editing?.name.trim() || editing.name.trim() === building.name) { setEditing(null); return }
    void action.run(signal => service.renameBuilding({ id: building.id, version: building.version, name: editing.name.trim() }, signal),
      () => { setEditing(null); onChanged(); return 'Building renamed.' })
  }
  function move(index: number, by: number) {
    const next = [...order]
    const [item] = next.splice(index, 1)
    next.splice(index + by, 0, item)
    setOrder(next)
    void action.run(signal => service.reorderBuildings(next.map(building => building.id), signal), () => { onChanged(); return 'Building order saved.' },
      () => { setOrder(buildings) })
  }
  function remove(building: Building) {
    confirm({ title: 'Delete building?', description: building.name + ' has no floors and will be removed.', action: 'Delete building', danger: true },
      () => void action.run(signal => service.deleteBuilding(building.id, signal), () => { onChanged(); return 'Building deleted.' }))
  }
  function removeFloor(floor: Floor) {
    confirm({ title: 'Delete floor?', description: `${floor.name} will be removed from ${floor.building}.`, action: 'Delete floor', danger: true },
      () => void action.run(signal => service.deleteFloor(floor.id, signal), () => { onChanged(); return 'Floor deleted.' }))
  }

  return <Dialog title="Buildings & Floors" description="Order buildings as they should appear in floor selectors. Open a floor to edit its plan." onClose={onClose}
    className="building-manager">
    <div className="sprint-stack">
      {action.error && <Alert tone="error">{action.error.code === 'CONCURRENT_UPDATE' ? 'Someone else changed this building. The list has been reloaded; try again.'
        : action.fieldError('name') ? 'Another building already has this name.' : action.error.message}</Alert>}
      <ol className="building-list">
        {order.map((building, index) => {
          const own = floors.filter(floor => floor.buildingId === building.id)
          return <li key={building.id}>
            <div className="building-row">
              {editing?.id === building.id ? <form className="building-rename" onSubmit={event => rename(event, building)}>
                <TextField label={'Name of ' + building.name} value={editing.name} maxLength={80} autoFocus disabled={action.busy}
                  onChange={event => setEditing({ id: building.id, name: event.target.value })} />
                <Button type="submit" className="button--compact" disabled={action.busy}>Save</Button>
                <Button variant="tertiary" className="button--compact" onClick={() => setEditing(null)}>Cancel</Button>
              </form> : <h3><Icon name="building" /> {building.name}<small>{own.length} {own.length === 1 ? 'floor' : 'floors'}</small></h3>}
              <div className="building-actions">
                <IconButton icon="chevronDown" label={'Move ' + building.name + ' up'} className="building-up" disabled={action.busy || index === 0} onClick={() => move(index, -1)} />
                <IconButton icon="chevronDown" label={'Move ' + building.name + ' down'} disabled={action.busy || index === order.length - 1} onClick={() => move(index, 1)} />
                <IconButton icon="edit" label={'Rename ' + building.name} disabled={action.busy} onClick={() => setEditing({ id: building.id, name: building.name })} />
                <IconButton icon="plus" label={'Add a floor to ' + building.name} disabled={action.busy}
                  onClick={() => onFloorDialog({ mode: 'create', buildingId: building.id, name: '', level: nextLevel(building.id) })} />
                <IconButton icon="trash" label={'Delete ' + building.name} disabled={action.busy || own.length > 0}
                  title={own.length ? 'Move or delete its floors first.' : 'Delete ' + building.name} onClick={() => remove(building)} />
              </div>
            </div>
            {own.length > 0 && <table className="data-table floor-table"><thead><tr><th scope="col">Level</th><th scope="col">Floor</th>
              <th scope="col" data-align="end">Elements</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
              <tbody>{[...own].sort((a, b) => b.level - a.level).map(floor => <tr key={floor.id}>
                <td>{floor.level}</td><th scope="row">{floor.name}</th><td data-align="end">{floor.elementCount}</td>
                <td><div className="admin-actions">
                  <Button variant="secondary" className="button--compact" onClick={() => onOpenFloor(floor.id)}>Open in editor</Button>
                  <IconButton icon="edit" label={'Edit ' + floor.name} disabled={action.busy} onClick={() => onFloorDialog({ mode: 'edit', ...floor })} />
                  <IconButton icon="copy" label={'Duplicate ' + floor.name} disabled={action.busy}
                    onClick={() => onFloorDialog({ mode: 'duplicate', sourceId: floor.id, buildingId: floor.buildingId, name: floor.name + ' (copy)', level: nextLevel(floor.buildingId) })} />
                  <IconButton icon="trash" label={'Delete ' + floor.name} disabled={action.busy || floor.elementCount > 0}
                    title={floor.elementCount ? 'Remove every element from this floor first.' : 'Delete ' + floor.name} onClick={() => removeFloor(floor)} />
                </div></td>
              </tr>)}</tbody></table>}
          </li>
        })}
      </ol>
      <form className="building-add" onSubmit={add}>
        <TextField label="New building" value={name} maxLength={80} disabled={action.busy} placeholder="e.g. Main Building" onChange={event => setName(event.target.value)} />
        <Button type="submit" disabled={action.busy || !name.trim()} loading={action.busy}><Icon name="plus" /> Add building</Button>
      </form>
    </div>
  </Dialog>
}
