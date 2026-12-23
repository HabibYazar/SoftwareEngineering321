import { t } from '../i18n/language'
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
    void action.run(signal => service.createBuilding(name.trim(), signal), building => { setName(''); onChanged(); return t('{0} added.', building.name) })
  }
  function rename(event: FormEvent, building: Building) {
    event.preventDefault()
    if (!editing?.name.trim() || editing.name.trim() === building.name) { setEditing(null); return }
    void action.run(signal => service.renameBuilding({ id: building.id, version: building.version, name: editing.name.trim() }, signal),
      () => { setEditing(null); onChanged(); return t('Building renamed.') })
  }
  function move(index: number, by: number) {
    const next = [...order]
    const [item] = next.splice(index, 1)
    next.splice(index + by, 0, item)
    setOrder(next)
    void action.run(signal => service.reorderBuildings(next.map(building => building.id), signal), () => { onChanged(); return t('Building order saved.') },
      () => { setOrder(buildings) })
  }
  function remove(building: Building) {
    confirm({ title: t('Delete building?'), description: t('{0} has no floors and will be removed.', building.name), action: t('Delete building'), danger: true },
      () => void action.run(signal => service.deleteBuilding(building.id, signal), () => { onChanged(); return t('Building deleted.') }))
  }
  function removeFloor(floor: Floor) {
    confirm({ title: t('Delete floor?'), description: t('{0} will be removed from {1}.', floor.name, floor.building), action: t('Delete floor'), danger: true },
      () => void action.run(signal => service.deleteFloor(floor.id, signal), () => { onChanged(); return t('Floor deleted.') }))
  }

  return <Dialog title={t('Buildings & Floors')} description={t('Order buildings as they should appear in floor selectors. Open a floor to edit its plan.')} onClose={onClose}
    className="building-manager">
    <div className="sprint-stack">
      {action.error && <Alert tone="error">{action.error.code === 'CONCURRENT_UPDATE' ? t('Someone else changed this building. The list has been reloaded; try again.')
        : action.fieldError('name') ? t('Another building already has this name.') : t(action.error.message)}</Alert>}
      <ol className="building-list">
        {order.map((building, index) => {
          const own = floors.filter(floor => floor.buildingId === building.id)
          return <li key={building.id}>
            <div className="building-row">
              {editing?.id === building.id ? <form className="building-rename" onSubmit={event => rename(event, building)}>
                <TextField label={t('Name of {0}', building.name)} value={editing.name} maxLength={80} autoFocus disabled={action.busy}
                  onChange={event => setEditing({ id: building.id, name: event.target.value })} />
                <Button type="submit" className="button--compact" disabled={action.busy}>{t('Save')}</Button>
                <Button variant="tertiary" className="button--compact" onClick={() => setEditing(null)}>{t('Cancel')}</Button>
              </form> : <h3><Icon name="building" /> {building.name}<small>{own.length === 1 ? t('{0} floor', own.length) : t('{0} floors', own.length)}</small></h3>}
              <div className="building-actions">
                <IconButton icon="chevronDown" label={t('Move {0} up', building.name)} className="building-up" disabled={action.busy || index === 0} onClick={() => move(index, -1)} />
                <IconButton icon="chevronDown" label={t('Move {0} down', building.name)} disabled={action.busy || index === order.length - 1} onClick={() => move(index, 1)} />
                <IconButton icon="edit" label={t('Rename {0}', building.name)} disabled={action.busy} onClick={() => setEditing({ id: building.id, name: building.name })} />
                <IconButton icon="plus" label={t('Add a floor to {0}', building.name)} disabled={action.busy}
                  onClick={() => onFloorDialog({ mode: 'create', buildingId: building.id, name: '', level: nextLevel(building.id) })} />
                <IconButton icon="trash" label={t('Delete {0}', building.name)} disabled={action.busy || own.length > 0}
                  title={own.length ? t('Move or delete its floors first.') : t('Delete {0}', building.name)} onClick={() => remove(building)} />
              </div>
            </div>
            {own.length > 0 && <table className="data-table floor-table"><thead><tr><th scope="col">{t('Level')}</th><th scope="col">{t('Floor')}</th>
              <th scope="col" data-align="end">{t('Elements')}</th><th scope="col"><span className="sr-only">{t('Actions')}</span></th></tr></thead>
              <tbody>{[...own].sort((a, b) => b.level - a.level).map(floor => <tr key={floor.id}>
                <td>{floor.level}</td><th scope="row">{floor.name}</th><td data-align="end">{floor.elementCount}</td>
                <td><div className="admin-actions">
                  <Button variant="secondary" className="button--compact" onClick={() => onOpenFloor(floor.id)}>{t('Open in editor')}</Button>
                  <IconButton icon="edit" label={t('Edit {0}', floor.name)} disabled={action.busy} onClick={() => onFloorDialog({ mode: 'edit', ...floor })} />
                  <IconButton icon="copy" label={t('Duplicate {0}', floor.name)} disabled={action.busy}
                    onClick={() => onFloorDialog({ mode: 'duplicate', sourceId: floor.id, buildingId: floor.buildingId, name: floor.name + ' (copy)', level: nextLevel(floor.buildingId) })} />
                  <IconButton icon="trash" label={t('Delete {0}', floor.name)} disabled={action.busy || floor.elementCount > 0}
                    title={floor.elementCount ? t('Remove every element from this floor first.') : t('Delete {0}', floor.name)} onClick={() => removeFloor(floor)} />
                </div></td>
              </tr>)}</tbody></table>}
          </li>
        })}
      </ol>
      <form className="building-add" onSubmit={add}>
        <TextField label={t('New building')} value={name} maxLength={80} disabled={action.busy} placeholder={t('e.g. Main Building')} onChange={event => setName(event.target.value)} />
        <Button type="submit" disabled={action.busy || !name.trim()} loading={action.busy}><Icon name="plus" /> {t('Add building')}</Button>
      </form>
    </div>
  </Dialog>
}
