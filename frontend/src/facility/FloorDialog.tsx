import { t } from '../i18n/language'
import { useState, type FormEvent } from 'react'
import { Dialog } from '../components/Dialog'
import { Alert, Button, TextField } from '../components/ui'
import { SelectField, useAction } from '../sprintWorkflows/ui'
import type { Building, FacilityService, Floor } from './model'

export type FloorDraft =
  | { mode: 'create'; buildingId: string; name: string; level: number }
  | { mode: 'edit'; id: string; version: number; buildingId: string; name: string; level: number }
  | { mode: 'duplicate'; sourceId: string; buildingId: string; name: string; level: number }

const titles = { create: 'Add Floor', edit: 'Edit Floor', duplicate: 'Duplicate Floor' }
const descriptions = {
  create: 'The new floor opens empty in the editor.',
  edit: 'Rename the floor, change its level or move it to another building.',
  duplicate: 'Rooms, spaces and zones are copied as a starting template. Beds are not copied, because a bed can only stand in one place.',
}

export function FloorDialog({ draft, buildings, service, onClose, onSaved }: {
  draft: FloorDraft; buildings: Building[]; service: FacilityService; onClose: () => void; onSaved: (floor: Floor) => void
}) {
  const [buildingId, setBuildingId] = useState(draft.buildingId)
  const [name, setName] = useState(draft.name)
  const [level, setLevel] = useState(String(draft.level))
  const [checked, setChecked] = useState(false)
  const action = useAction()
  const number = Number(level)
  const errors = {
    building: !buildingId ? t('Choose a building.') : undefined,
    name: !name.trim() ? t('Enter a floor name.') : undefined,
    level: !level.trim() || !Number.isInteger(number) || number < -10 || number > 100 ? t('Enter a whole number between -10 and 100.') : undefined,
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    setChecked(true)
    if (errors.building || errors.name || errors.level) return
    const input = { buildingId, name: name.trim(), level: number }
    void action.run(signal => draft.mode === 'edit' ? service.updateFloor({ id: draft.id, version: draft.version, ...input }, signal)
      : draft.mode === 'duplicate' ? service.duplicateFloor(draft.sourceId, input, signal).then(map => map.floor)
      : service.createFloor(input, signal),
    floor => { onSaved(floor); return draft.mode === 'edit' ? t('Floor updated.') : draft.mode === 'duplicate' ? t('Floor duplicated.') : t('Floor added.') })
  }

  return <Dialog title={t(titles[draft.mode])} description={t(descriptions[draft.mode])} onClose={onClose}>
    <form className="sprint-stack" onSubmit={submit} noValidate>
      {action.error && <Alert tone="error">{action.fieldError('level') ? t('This building already has a floor on this level.')
        : action.error.code === 'CONCURRENT_UPDATE' ? t('Someone else changed this floor. Close the dialog and reload before editing it.') : t(action.error.message)}</Alert>}
      <SelectField label={t('Building')} value={buildingId} disabled={action.busy} error={checked ? errors.building : undefined} onChange={event => setBuildingId(event.target.value)}>
        {!buildingId && <option value="">{t('Select a building')}</option>}
        {buildings.map(building => <option key={building.id} value={building.id}>{building.name}</option>)}
      </SelectField>
      <TextField label={t('Floor name')} required maxLength={80} value={name} disabled={action.busy}
        error={checked ? errors.name : undefined} onChange={event => setName(event.target.value)} />
      <TextField label={t('Floor number (level)')} required type="number" min={-10} max={100} step={1} value={level} disabled={action.busy}
        hint={t('0 is the ground floor; negative numbers are basements.')} error={checked ? errors.level : undefined} onChange={event => setLevel(event.target.value)} />
      <div className="dialog-actions"><Button variant="secondary" disabled={action.busy} onClick={onClose}>{t('Cancel')}</Button>
        <Button type="submit" loading={action.busy} disabled={action.busy}>{draft.mode === 'edit' ? t('Save floor') : draft.mode === 'duplicate' ? t('Duplicate floor') : t('Add floor')}</Button></div>
    </form>
  </Dialog>
}
