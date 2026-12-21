import { t } from '../i18n'
import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { wardOccupancyPath } from '../auth/routing'
import { useFeedback } from '../components/FeedbackProvider'
import type { RegisterHeaderRefresh } from '../components/refresh'
import { RefreshControl, useRefreshableResource } from '../components/refreshFeedback'
import { Alert, Button, Card, TextField } from '../components/ui'
import { useResource } from '../components/useResource'
import { Resource, SelectField, useAction, WorkflowPage } from '../sprintWorkflows/ui'
import { elapsed } from './elapsed'
import type { CleaningBed, InventoryBed, InventoryWard, WardInventoryService } from './inventory'
import { PlanCanvas, StatusSymbol } from './PlanCanvas'
import { localPlans } from './spatial'
import { useBedStatus } from './useBedStatus'
import { WardPlan, WardTabs } from './WardPlan'

type Props = { service?: WardInventoryService; demo: boolean; registerHeader?: RegisterHeaderRefresh }
type Draft = { type: 'ward'; id?: string; active?: boolean; value: string }
  | { type: 'bed'; id?: string; wardId: string; value: string; version?: number }

export function WardInventoryPage({ canManage, ...props }: Props & { canManage: boolean }) {
  return <WorkflowPage title={t("Ward and bed management")} description={t("Review ward inventory, manage beds and update bed status.")} demo={props.demo}>
    {props.service ? <WardInventory service={props.service} demo={props.demo} canManage={canManage} registerHeader={props.registerHeader} />
      : <Card className="sprint-stack"><h2>{t("Ward inventory")}</h2>
        <Alert>{t("Ward and bed management is unavailable. The server currently provides the occupancy census only.")}</Alert>
        <p><a href={'#' + wardOccupancyPath}>{t("View ward occupancy")}</a></p>
        <div className="admin-actions">
          {canManage && <><Button disabled>{t("Add ward")}</Button><Button disabled>{t("Add bed")}</Button></>}
          <Button disabled>{t("Change bed status")}</Button>
        </div>
      </Card>}
  </WorkflowPage>
}

const lower = (value: string) => value.toLocaleLowerCase('tr')

function WardInventory({ service, demo, canManage, registerHeader }: Required<Pick<Props, 'service' | 'demo'>>
  & Pick<Props, 'registerHeader'> & { canManage: boolean }) {
  const [wardId, setWardId] = useState('')
  const [search, setSearch] = useState('')
  const [focusBed, setFocusBed] = useState('')
  const [draft, setDraft] = useState<Draft | null>(null)
  const [error, setError] = useState('')
  const load = useCallback((signal: AbortSignal) => service.list(signal), [service])
  const inventory = useRefreshableResource(load, 'Ward inventory', demo)
  const action = useAction()
  const status = useBedStatus(service, inventory.retry, demo)
  const { confirm } = useFeedback()
  const blocked = action.busy || status.busy || inventory.state.status !== 'success'
  const prefix = demo ? 'Demo: ' : ''

  function save(event: FormEvent) {
    event.preventDefault()
    if (!draft || blocked) return
    const value = draft.value.trim()
    if (!value || (draft.type === 'bed' && !draft.wardId)) {
      setError(draft.type === 'bed' ? 'Choose a ward and enter a bed label.' : 'Enter a ward name.')
      return
    }
    const change = draft
    void action.run(signal => change.type === 'ward' ? service.saveWard({ id: change.id, name: value, active: change.active }, signal)
      : service.saveBed({ id: change.id, wardId: change.wardId, label: value, version: change.version }, signal), () => {
      if (change.type === 'bed') setWardId(change.wardId)
      setDraft(null); inventory.retry(); return prefix + 'Ward inventory updated.'
    })
  }
  useEffect(() => {
    if (draft) document.querySelector<HTMLElement>('.ward-action input')?.focus()
  }, [draft?.id, draft?.type])
  const startEdit = (next: Draft) => { setError(''); setDraft(next) }

  function toggleWard(ward: InventoryWard) {
    const verb = ward.active ? 'Close' : 'Reopen'
    confirm({ title: verb + ' ward?', description: ward.name, action: verb + ' ward', danger: ward.active },
      () => void action.run(signal => service.setWardActive(ward.id, !ward.active, signal, ward.name), () => {
        inventory.retry(); return prefix + 'Ward status updated.'
      }))
  }
  function removeBed(bed: InventoryBed, ward: InventoryWard) {
    confirm({ title: 'Remove bed?', description: t('Remove') + ' · ' + bed.label + ' · ' + ward.name + '.', action: 'Remove bed', danger: true },
      () => void action.run(signal => service.removeBed(bed.id, signal), () => {
        inventory.retry(); return prefix + 'Bed removed.'
      }))
  }

  return <>
    <RefreshControl label={t("Refresh ward inventory")} pending={inventory.state.status === 'loading'} refreshing={inventory.refreshing}
      lastSuccess={inventory.lastSuccess} disabled={action.busy} onRefresh={inventory.refresh} registerHeader={registerHeader} />
    <Resource resource={inventory.display} loading="Loading ward inventory…">{wards => {
      const ward = wards.find(w => w.id === wardId) ?? wards.find(w => w.active) ?? wards[0]
      const query = lower(search.trim())
      const hits = query ? wards.flatMap(w => w.beds.filter(b => lower(b.label).includes(query)).map(b => ({ ward: w, bed: b }))).slice(0, 8) : []
      return <>
        <div className="board-bar">
          <div className="bed-search"><input type="search" className="text-field" placeholder={t('Find a bed')} aria-label={t('Find a bed')} value={search}
            onChange={e => setSearch(e.target.value)} />
            {query && <ul>{hits.map(hit => <li key={hit.bed.id}><button type="button" onClick={() => {
              setWardId(hit.ward.id); setFocusBed(hit.bed.id); setSearch('')
            }}><StatusSymbol status={hit.bed.status} /><strong>{hit.bed.label}</strong><small>{hit.ward.name}</small></button></li>)}
              {!hits.length && <li role="status">{t('No matching beds.')}</li>}</ul>}
          </div>
          {canManage && <>
            <Button disabled={blocked || !ward} onClick={() => startEdit({ type: 'bed', wardId: ward?.id ?? '', value: '' })}>{t("Add bed")}</Button>
            <Button variant="secondary" disabled={blocked} onClick={() => startEdit({ type: 'ward', value: '' })}>{t("Add ward")}</Button>
            {ward && <><Button variant="secondary" disabled={blocked} onClick={() => startEdit({ type: 'ward', id: ward.id, value: ward.name, active: ward.active })}>{t("Rename ward")}</Button>
              <Button variant="secondary" disabled={blocked} onClick={() => toggleWard(ward)}>{t(ward.active ? 'Close ward' : 'Reopen ward')}</Button></>}
          </>}
        </div>
        {draft && <Card className="ward-action"><form className="board-form" onSubmit={save} noValidate>
          <TextField label={t(draft.type === 'ward' ? 'Ward name' : 'Bed label')} required
            maxLength={draft.type === 'ward' ? 120 : 40} value={draft.value} error={error}
            onChange={event => { setDraft({ ...draft, value: event.target.value }); setError('') }} />
          {draft.type === 'bed' && <SelectField label={t("Ward")} required value={draft.wardId} onChange={event =>
            setDraft({ ...draft, wardId: event.target.value })}>
            <option value="">{t("Select a ward")}</option>{wards.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
          </SelectField>}
          <Button type="submit" disabled={blocked}>{t("Save")}</Button>
          <Button variant="secondary" disabled={action.busy} onClick={() => setDraft(null)}>{t("Cancel")}</Button>
        </form></Card>}
        {!ward ? <p role="status">{t("No wards in the inventory.")}</p> : <>
          <WardTabs wards={wards} value={ward.id} onChange={id => { setWardId(id); setFocusBed('') }} />
          <WardPlan key={ward.id + ward.beds.length} ward={ward} focusBed={focusBed} disabled={blocked} onStatus={status.change}
            actions={bed => canManage && <div className="map-row">
              <button type="button" disabled={blocked} onClick={() => startEdit({ type: 'bed', id: bed.id, value: bed.label, wardId: ward.id, version: bed.version })}>{t("Edit or move")}</button>
              <button type="button" className="danger" disabled={blocked || bed.status === 'OCCUPIED'} onClick={() => removeBed(bed, ward)}>{t("Remove bed")}</button>
            </div>} />
        </>}
      </>
    }}</Resource>
  </>
}

export function BedCleaningPage({ canViewWards = false, ...props }: Props & { canViewWards?: boolean }) {
  return <WorkflowPage title={t("Bed cleaning")} description={t("Review beds waiting for cleaning and mark them available.")} demo={props.demo}>
    {props.service ? <CleaningQueue service={props.service} demo={props.demo} canViewWards={canViewWards} registerHeader={props.registerHeader} />
      : <Card className="sprint-stack"><h2>{t("Beds waiting for cleaning")}</h2>
        <Alert>{t("The cleaning queue and status updates require the bed management API.")}</Alert>
        <div><Button disabled>{t("Mark as available")}</Button></div>
      </Card>}
  </WorkflowPage>
}

function CleaningQueue({ service, demo, canViewWards, registerHeader }: Required<Pick<Props, 'service' | 'demo'>>
  & Pick<Props, 'registerHeader'> & { canViewWards: boolean }) {
  const load = useCallback((signal: AbortSignal) => service.cleaning(signal), [service])
  const queue = useRefreshableResource(load, 'Bed cleaning queue', demo)
  const loadWards = useCallback((signal: AbortSignal) => service.list(signal), [service])
  const wards = useResource(canViewWards ? loadWards : null)
  const action = useAction()
  const { confirm } = useFeedback()
  const blocked = action.busy || queue.state.status !== 'success'
  function finish(bed: CleaningBed) {
    confirm({ title: 'Mark bed available?', description: bed.wardName + ' · ' + bed.label, action: 'Mark as available' },
      () => void action.run(signal => service.finishCleaning(bed.id, signal), () => {
        queue.retry(); if (canViewWards) wards.retry(); return (demo ? 'Demo: ' : '') + 'Bed marked available.'
      }))
  }
  return <>
    <RefreshControl label={t("Refresh cleaning queue")} pending={queue.state.status === 'loading'} refreshing={queue.refreshing}
      lastSuccess={queue.lastSuccess} disabled={action.busy} onRefresh={queue.refresh} registerHeader={registerHeader} />
    <Resource resource={queue.display} loading="Loading beds waiting for cleaning…">{beds => {
      if (!beds.length) return <Card className="board-clear"><StatusSymbol status="AVAILABLE" /><p role="status">{t("No beds are waiting for cleaning.")}</p></Card>
      const names = [...new Set(beds.map(bed => bed.wardName))]
      const oldest = Math.max(...beds.map(bed => bed.waitingSince ? Date.now() - Date.parse(bed.waitingSince) : 0), 1)
      return <div className="cleaning-board">{names.map(name => {
        const rows = beds.filter(bed => bed.wardName === name)
          .sort((a, b) => Date.parse(a.waitingSince ?? '') - Date.parse(b.waitingSince ?? '') || 0)
        return <Card key={name}><h2>{name} <small>{rows.length}</small></h2>
          <CleaningMap rows={rows} ward={wards.lastSuccess?.data.find(ward => rows.some(row => ward.beds.some(bed => bed.id === row.id)))} onPick={blocked ? undefined : finish} />
          <ul>{rows.map(bed => <li key={bed.id}><StatusSymbol status="CLEANING" />
            <div><strong>{bed.label}</strong>{bed.waitingSince && <><small>{elapsed(bed.waitingSince)}</small>
              <i><b style={{ width: Math.max(4, (Date.now() - Date.parse(bed.waitingSince)) / oldest * 100) + '%' }} /></i></>}</div>
            <Button variant="secondary" disabled={blocked} onClick={() => finish(bed)}>{t("Mark as available")}</Button></li>)}</ul>
        </Card>
      })}</div>
    }}</Resource>
  </>
}

/** Shows where the waiting beds are. Cleaning staff cannot read the ward census, so other beds are never implied. */
function CleaningMap({ rows, ward, onPick }: { rows: CleaningBed[]; ward?: InventoryWard; onPick?: (bed: CleaningBed) => void }) {
  const wardId = ward?.id ?? rows[0]?.wardId
  if (!wardId || (!ward && !localPlans.has(wardId))) return null
  const known: InventoryBed[] = ward?.beds ?? rows.map(row => ({ id: row.id, label: row.label, status: 'CLEANING' }))
  let plan
  try { plan = localPlans.read(wardId, known) } catch { return null }
  const pick = (target: EventTarget) => {
    const row = rows.find(item => item.id === (target as Element).closest<SVGElement>('[data-id]')?.dataset.id)
    if (row) onPick?.(row)
  }
  return <div className="map-window cleaning-map"><PlanCanvas plan={plan} beds={new Map(known.map(bed => [bed.id, bed]))} pickable="CLEANING"
    aria-label={rows[0].wardName} onClick={e => pick(e.target)}
    onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(e.target) } }} /></div>
}
