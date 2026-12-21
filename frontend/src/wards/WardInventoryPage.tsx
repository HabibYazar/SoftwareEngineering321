import { t } from '../i18n'
import { InventoryChart } from '../analytics/Charts'
import { useCallback, useState, type FormEvent } from 'react'
import { wardOccupancyPath } from '../auth/routing'
import { useFeedback } from '../components/FeedbackProvider'
import type { RegisterHeaderRefresh } from '../components/refresh'
import { RefreshControl, useRefreshableResource } from '../components/refreshFeedback'
import { Alert, Button, Card, TextField } from '../components/ui'
import { Resource, SelectField, useAction, WorkflowPage } from '../sprintWorkflows/ui'
import { bedStatusLabels, manualBedStatuses, type InventoryBed, type InventoryWard, type ManualBedStatus, type WardInventoryService } from './inventory'

type Props = { service?: WardInventoryService; demo: boolean; registerHeader?: RegisterHeaderRefresh }
type Draft = { type: 'ward'; id?: string; active?: boolean; value: string }
  | { type: 'bed'; id?: string; wardId: string; value: string; version?: number }
type StatusDraft = { bed: InventoryBed; status: ManualBedStatus; reason: string }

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

function WardInventory({ service, demo, canManage, registerHeader }: Required<Pick<Props, 'service' | 'demo'>>
  & Pick<Props, 'registerHeader'> & { canManage: boolean }) {
  const [filter, setFilter] = useState('')
  const [draft, setDraft] = useState<Draft | null>(null)
  const [status, setStatus] = useState<StatusDraft | null>(null)
  const [error, setError] = useState('')
  const load = useCallback((signal: AbortSignal) => service.list(signal), [service])
  const inventory = useRefreshableResource(load, 'Ward inventory', demo)
  const action = useAction()
  const { confirm } = useFeedback()
  const blocked = action.busy || inventory.state.status !== 'success'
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
      setDraft(null); inventory.retry(); return prefix + 'Ward inventory updated.'
    })
  }

  function changeStatus(event: FormEvent) {
    event.preventDefault()
    if (!status || blocked) return
    const value = status
    if (value.status === 'OUT_OF_SERVICE' && !value.reason.trim()) {
      setError('Enter the reason this bed is out of service.'); return
    }
    confirm({ title: 'Change bed status?', description: value.bed.label + ' → ' + t(bedStatusLabels[value.status]) + '.',
      action: 'Change status' }, () => void action.run(signal => service.setStatus(value.bed.id, value.status, value.reason, signal), () => {
      setStatus(null); inventory.retry(); return prefix + 'Bed status updated.'
    }))
  }

  const startEdit = (next: Draft) => { setStatus(null); setError(''); setDraft(next) }
  const startStatus = (bed: InventoryBed) => {
    if (bed.status === 'OCCUPIED') return
    setDraft(null); setError(''); setStatus({ bed, status: bed.status, reason: bed.reason ?? '' })
  }
  return <>
    <RefreshControl label={t("Refresh ward inventory")} pending={inventory.state.status === 'loading'} refreshing={inventory.refreshing}
      lastSuccess={inventory.lastSuccess} disabled={action.busy} onRefresh={inventory.refresh} registerHeader={registerHeader} />
    <Resource resource={inventory.display} loading="Loading ward inventory…">{wards => <>
      <InventoryChart beds={wards.flatMap(ward=>ward.beds)}/>
      {canManage && <div className="admin-actions">
        <Button disabled={blocked} onClick={() => startEdit({ type: 'ward', value: '' })}>{t("Add ward")}</Button>
        <Button disabled={blocked || !wards.length} onClick={() => startEdit({ type: 'bed', wardId: '', value: '' })}>{t("Add bed")}</Button>
      </div>}
      {draft && <Card><h2>{t(draft.id ? 'Edit ' : 'Add ')}{draft.type}</h2>
        <form className="admin-filters" onSubmit={save} noValidate>
          <TextField label={t(draft.type === 'ward' ? 'Ward name' : 'Bed label')} required
            maxLength={draft.type === 'ward' ? 120 : 40} value={draft.value} error={t(error)}
            onChange={event => { setDraft({ ...draft, value: event.target.value }); setError('') }} />
          {draft.type === 'bed' && <SelectField label={t("Ward")} required value={draft.wardId} onChange={event =>
            setDraft({ ...draft, wardId: event.target.value })}>
            <option value="">{t("Select a ward")}</option>{wards.map(ward => <option key={ward.id} value={ward.id}>{ward.name}</option>)}
          </SelectField>}
          <div className="admin-actions"><Button type="submit" disabled={blocked}>{t("Save")} {draft.type}</Button>
            <Button variant="secondary" disabled={action.busy} onClick={() => setDraft(null)}>{t("Cancel")}</Button></div>
        </form>
      </Card>}
      {status && <Card><h2>{t("Change status for")} {status.bed.label}</h2>
        <form className="admin-filters" noValidate onSubmit={changeStatus}>
          <SelectField label={t("Bed status")} value={status.status} onChange={event => {
            setStatus({ ...status, status: event.target.value as ManualBedStatus }); setError('')
          }}>{manualBedStatuses.map(item => <option key={item} value={item}>{t(bedStatusLabels[item])}</option>)}</SelectField>
          {status.status === 'OUT_OF_SERVICE' && <TextField label={t("Reason")} required maxLength={500} error={t(error)} value={status.reason}
            onChange={event => { setStatus({ ...status, reason: event.target.value }); setError('') }} />}
          <div className="admin-actions"><Button type="submit" disabled={blocked}>{t("Apply bed status")}</Button>
            <Button variant="secondary" disabled={action.busy} onClick={() => setStatus(null)}>{t("Cancel")}</Button></div>
        </form>
      </Card>}
      {!wards.length && <p role="status">{t("No wards in the inventory.")}</p>}
      <label className="field">{t("Filter wards by name, bed or status")}
        <input className="text-field" type="search" value={filter} onChange={e => setFilter(e.target.value)} /></label>
      {wards.filter(ward => [ward.name, ...ward.beds.flatMap(bed => [bed.label, bedStatusLabels[bed.status], t(bedStatusLabels[bed.status])])]
        .some(value => value.toLocaleLowerCase('tr').includes(filter.trim().toLocaleLowerCase('tr')))).map(ward => <WardCard key={ward.id} ward={ward} blocked={blocked}
        canManage={canManage} onEditWard={() => startEdit({ type: 'ward', id: ward.id, value: ward.name, active: ward.active })}
        onEditBed={bed => startEdit({ type: 'bed', id: bed.id, value: bed.label, wardId: ward.id, version: bed.version })}
        onStatus={startStatus} onActivate={() => {
          const verb = ward.active ? 'Close' : 'Reopen'
          confirm({ title: verb + ' ward?', description: ward.name, action: verb + ' ward', danger: ward.active },
            () => void action.run(signal => service.setWardActive(ward.id, !ward.active, signal, ward.name), () => {
              inventory.retry(); return prefix + 'Ward status updated.'
            }))
        }} onRemoveBed={bed => {
          confirm({ title: 'Remove bed?', description: t('Remove') + ' · ' + bed.label + ' · ' + ward.name + '.', action: 'Remove bed', danger: true },
            () => void action.run(signal => service.removeBed(bed.id, signal), () => {
              inventory.retry(); return prefix + 'Bed removed.'
            }))
        }} />)}
    </>}</Resource>
  </>
}

function WardCard({ ward, blocked, canManage, onEditWard, onEditBed, onStatus, onActivate, onRemoveBed }: {
  ward: InventoryWard; blocked: boolean; canManage: boolean; onEditWard: () => void; onActivate: () => void
  onEditBed: (bed: InventoryBed) => void; onStatus: (bed: InventoryBed) => void; onRemoveBed: (bed: InventoryBed) => void
}) {
  return <Card className="sprint-stack"><div className="admin-heading-row"><h2>{ward.name}</h2>
    <span className="status-chip">{t(ward.active ? 'Active' : 'Closed')}</span></div>
    {canManage && <div className="admin-actions">
      <Button variant="secondary" disabled={blocked} onClick={onEditWard}>{t("Rename ward")}</Button>
      <Button variant="secondary" disabled={blocked} onClick={onActivate}>{t(ward.active ? 'Close ward' : 'Reopen ward')}</Button>
    </div>}
    {ward.beds.length ? <ul className="clinical-card-list inventory-beds">{ward.beds.map(bed => <li key={bed.id} data-bed={bed.status}>
      <div><strong>{bed.label}</strong><p>{t(bedStatusLabels[bed.status])}</p>{bed.reason && <p>{bed.reason}</p>}</div>
      <div className="admin-actions">
        <Button variant="secondary" disabled={blocked || bed.status === 'OCCUPIED'} onClick={() => onStatus(bed)}>{t("Change status")}</Button>
        {canManage && <>
          <Button variant="secondary" disabled={blocked} onClick={() => onEditBed(bed)}>{t("Edit or move")}</Button>
          <Button variant="danger" disabled={blocked || bed.status === 'OCCUPIED'} onClick={() => onRemoveBed(bed)}>{t("Remove")}</Button>
        </>}
      </div>
    </li>)}</ul> : <p role="status">{t("No beds allocated to this ward.")}</p>}
  </Card>
}

export function BedCleaningPage(props: Props) {
  return <WorkflowPage title={t("Bed cleaning")} description={t("Review beds waiting for cleaning and mark them available.")} demo={props.demo}>
    {props.service ? <CleaningQueue service={props.service} demo={props.demo} registerHeader={props.registerHeader} />
      : <Card className="sprint-stack"><h2>{t("Beds waiting for cleaning")}</h2>
        <Alert>{t("The cleaning queue and status updates require the bed management API.")}</Alert>
        <div><Button disabled>{t("Mark as available")}</Button></div>
      </Card>}
  </WorkflowPage>
}

function CleaningQueue({ service, demo, registerHeader }: Required<Pick<Props, 'service' | 'demo'>> & Pick<Props, 'registerHeader'>) {
  const load = useCallback((signal: AbortSignal) => service.cleaning(signal), [service])
  const queue = useRefreshableResource(load, 'Bed cleaning queue', demo)
  const action = useAction()
  const { confirm } = useFeedback()
  return <Card className="sprint-stack"><h2>{t("Beds waiting for cleaning")}</h2>
    <RefreshControl label={t("Refresh cleaning queue")} pending={queue.state.status === 'loading'} refreshing={queue.refreshing}
      lastSuccess={queue.lastSuccess} disabled={action.busy} onRefresh={queue.refresh} registerHeader={registerHeader} />
    <Resource resource={queue.display} loading="Loading beds waiting for cleaning…">{beds => beds.length
      ? <ul className="clinical-card-list">{beds.map(bed => <li key={bed.id}>
        <div><strong>{bed.label}</strong><p>{bed.wardName} {t("· Cleaning")}</p></div>
        <Button variant="secondary" disabled={action.busy || queue.state.status !== 'success'} onClick={() => {
          confirm({ title: 'Mark bed available?', description: bed.wardName + ' · ' + bed.label, action: 'Mark as available' },
            () => void action.run(signal => service.finishCleaning(bed.id, signal), () => {
              queue.retry(); return (demo ? 'Demo: ' : '') + 'Bed marked available.'
            }))
        }}>{t("Mark as available")}</Button>
      </li>)}</ul> : <p role="status">{t("No beds are waiting for cleaning.")}</p>}</Resource>
  </Card>
}
