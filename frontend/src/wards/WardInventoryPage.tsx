import { useCallback, useState, type FormEvent, type ReactNode } from 'react'
import { bedCleaningPath, wardManagementPath, wardOccupancyPath } from '../auth/routing'
import { Dialog } from '../components/Dialog'
import { useFeedback } from '../components/FeedbackProvider'
import { MissingPermission } from '../components/MissingPermission'
import type { RegisterHeaderRefresh } from '../components/refresh'
import { RefreshControl, useRefreshableResource } from '../components/refreshFeedback'
import { formatDateTime } from '../components/time'
import { useResource } from '../components/useResource'
import { Alert, Button, Card, Icon, IconButton, TextField } from '../components/ui'
import { FacilityMapView } from '../facility/FacilityMapView'
import { MapEditor } from '../facility/MapEditor'
import type { FacilityService } from '../facility/model'
import { Resource, SelectField, useAction, WorkflowPage } from '../sprintWorkflows/ui'
import { bedRows, BedTable } from './BedTable'
import { bedStatusLabels, manualBedStatuses, type InventoryBed, type InventoryWard, type ManualBedStatus, type WardInventoryService } from './inventory'

type Props = { service?: WardInventoryService; facility?: FacilityService; demo: boolean; registerHeader?: RegisterHeaderRefresh }
type Draft = { type: 'ward'; ward?: InventoryWard } | { type: 'bed'; bed?: InventoryBed; wardId: string }
type StatusBed = Pick<InventoryBed, 'id' | 'label' | 'status' | 'reason'>
type View = 'beds' | 'wards' | 'map' | 'editor'
const viewLabels: Record<View, string> = { beds: 'Beds', wards: 'Wards', map: 'Floor Map', editor: 'Map Editor' }

export function WardInventoryPage({ canManage, canChangeStatus = true, canListDepartments = true, onMapDirty, ...props }: Props & {
  canManage: boolean; canChangeStatus?: boolean; canListDepartments?: boolean; onMapDirty?: (dirty: boolean) => void
}) {
  return <WorkflowPage path={wardManagementPath} demo={props.demo}>
    {props.service ? <WardInventory {...props} service={props.service} canManage={canManage} canChangeStatus={canChangeStatus}
      canListDepartments={canListDepartments} onMapDirty={onMapDirty} />
      : <Card className="sprint-stack"><h2>Ward inventory</h2>
        <Alert>Ward and bed management is unavailable. The server currently provides the occupancy census only.</Alert>
        <p><a href={'#' + wardOccupancyPath}>View ward occupancy</a></p>
        <div className="admin-actions">
          {canManage && <><Button disabled>Add ward</Button><Button disabled>Add bed</Button></>}
          {canChangeStatus && <Button disabled>Change bed status</Button>}
        </div>
      </Card>}
  </WorkflowPage>
}

function WardInventory({ service, facility, demo, canManage, canChangeStatus, canListDepartments, registerHeader, onMapDirty }: Props & {
  service: WardInventoryService; canManage: boolean; canChangeStatus: boolean; canListDepartments: boolean; onMapDirty?: (dirty: boolean) => void
}) {
  const [view, setView] = useState<View>('beds')
  const [draft, setDraft] = useState<Draft | null>(null)
  const [statusBed, setStatusBed] = useState<StatusBed | null>(null)
  const [mapDirty, setMapDirty] = useState(false)
  const [editorRefresh, setEditorRefresh] = useState(0)
  const load = useCallback((signal: AbortSignal) => service.list(signal), [service])
  const inventory = useRefreshableResource(load, 'Ward inventory', demo)
  const action = useAction()
  const { confirm } = useFeedback()
  const blocked = action.busy || inventory.state.status !== 'success'
  const prefix = demo ? 'Demo: ' : ''
  // Harita, yatak listesi her yenilendiğinde aynı anda yenilenir.
  const revision = inventory.lastSuccess?.timestamp ?? 0
  const views: View[] = ['beds', ...(canManage ? ['wards' as const] : []), ...(facility ? ['map' as const] : []), ...(facility && canManage ? ['editor' as const] : [])]
  const reportDirty = useCallback((dirty: boolean) => { setMapDirty(dirty); onMapDirty?.(dirty) }, [onMapDirty])

  function open(next: View) {
    if (next === view) return
    if (!mapDirty) { setView(next); return }
    confirm({ title: 'Leave the map editor?', description: 'Changes to the floor plan that were not saved will be lost.', action: 'Discard changes', danger: true },
      () => setView(next))
  }
  function saved(message: string) { inventory.retry(); return prefix + message }

  function removeBed(bed: InventoryBed, wardName: string) {
    confirm({ title: 'Remove bed?', description: 'Remove ' + bed.label + ' from ' + wardName + '.', action: 'Remove bed', danger: true },
      () => void action.run(signal => service.removeBed(bed.id, signal), () => saved('Bed removed.')))
  }
  function toggleWard(ward: InventoryWard) {
    const verb = ward.active ? 'Close' : 'Reopen'
    confirm({ title: verb + ' ward?', description: ward.name, action: verb + ' ward', danger: ward.active },
      () => void action.run(signal => service.setWardActive(ward.id, !ward.active, signal, ward.name), () => saved('Ward status updated.')))
  }

  return <>
    <div className="admin-heading-row">
      <div className="segmented" role="group" aria-label="View">{views.map(item =>
        <button key={item} type="button" aria-pressed={view === item} onClick={() => open(item)}>{viewLabels[item]}</button>)}</div>
      <div className="page-actions">
        {canManage && <><Button variant="secondary" disabled={blocked} onClick={() => setDraft({ type: 'ward' })}><Icon name="plus" /> Add ward</Button>
          <Button disabled={blocked || !inventory.lastSuccess?.data.length} onClick={() => setDraft({ type: 'bed', wardId: '' })}><Icon name="plus" /> Add bed</Button></>}
        <RefreshControl label="Refresh ward inventory" pending={inventory.state.status === 'loading'} refreshing={inventory.refreshing}
          lastSuccess={inventory.lastSuccess} disabled={action.busy || mapDirty} onRefresh={() => { if (inventory.refresh()) setEditorRefresh(previous => previous + 1) }} registerHeader={registerHeader} />
      </div>
    </div>
    <Resource resource={inventory.display} loading="Loading ward inventory…">{wards => <>
      {view === 'beds' && <BedTable beds={bedRows(wards)} actions={bed => <div className="admin-actions">
        {canChangeStatus && <Button variant="secondary" className="button--compact" disabled={blocked || bed.status === 'OCCUPIED'}
          title={bed.status === 'OCCUPIED' ? 'Discharge the patient to free this bed.' : undefined} onClick={() => setStatusBed(bed)}>Change status</Button>}
        {canManage && <>
          <IconButton icon="edit" label={'Edit or move bed ' + bed.label} disabled={blocked} onClick={() => setDraft({ type: 'bed', bed, wardId: bed.wardId })} />
          <IconButton icon="trash" label={'Remove bed ' + bed.label} disabled={blocked || bed.status === 'OCCUPIED'} onClick={() => removeBed(bed, bed.wardName)} />
        </>}
      </div>} />}
      {view === 'wards' && <WardTable wards={wards} facility={facility} blocked={blocked} onEdit={ward => setDraft({ type: 'ward', ward })} onToggle={toggleWard} />}
      {view === 'map' && facility && <section className="card sprint-stack" aria-label="Floor map">
        <FacilityMapView service={facility} revision={revision} behavior={{ bedActions: element => {
          const status = element.bed?.status
          if (!canChangeStatus || !status || !element.bedId) return null
          return status === 'OCCUPIED' ? <p className="muted">Discharge the patient to change this bed’s status.</p>
            : <Button variant="secondary" disabled={blocked} onClick={() => setStatusBed({ id: element.bedId!, label: element.label ?? '', status, reason: element.bed?.statusReason })}>
              Change bed status</Button>
        } }} /></section>}
      {view === 'editor' && facility && <section className="card" aria-label="Map editor">
        {!canListDepartments ? <MissingPermission permissions={['viewDoctors']} subject="Editing the floor plan" /> : <MapEditor service={facility} refresh={editorRefresh} wards={wards} onDirtyChange={reportDirty} onSaved={() => inventory.retry()}
          onCreateBed={async (wardId, label, signal) => { await service.saveBed({ wardId, label }, signal); inventory.retry() }} />}</section>}
      {!wards.length && view !== 'editor' && <p role="status">No wards in the inventory.</p>}
      {draft && <InventoryDialog key={draft.type} draft={draft} wards={wards} service={service} facility={facility}
        canListDepartments={canListDepartments} onClose={() => setDraft(null)}
        onSaved={() => { setDraft(null); return saved('Ward inventory updated.') }} />}
    </>}</Resource>
    {statusBed && <BedStatusDialog bed={statusBed} service={service} onClose={() => setStatusBed(null)}
      onSaved={() => { setStatusBed(null); return saved('Bed status updated.') }} />}
  </>
}

function WardTable({ wards, facility, blocked, onEdit, onToggle }: {
  wards: InventoryWard[]; facility?: FacilityService; blocked: boolean; onEdit: (ward: InventoryWard) => void; onToggle: (ward: InventoryWard) => void
}) {
  const count = (ward: InventoryWard, status: InventoryBed['status']) => ward.beds.filter(bed => bed.status === status).length
  return <section className="table-card" aria-labelledby="ward-table"><div className="table-toolbar"><h2 id="ward-table">Wards</h2></div>
    <div className="table-scroll" role="region" aria-labelledby="ward-table" tabIndex={0}>
      <table className="data-table"><thead><tr><th scope="col">Ward</th>{facility && <th scope="col">Department</th>}<th scope="col" data-align="end">Beds</th>
        <th scope="col" data-align="end">Occupied</th><th scope="col" data-align="end">Available</th><th scope="col">Status</th><th scope="col">Actions</th></tr></thead>
        <tbody>{wards.map(ward => <tr key={ward.id}><th scope="row">{ward.name}</th>{facility && <td>{ward.department ?? 'Not assigned'}</td>}
          <td data-align="end">{ward.beds.length}</td><td data-align="end">{count(ward, 'OCCUPIED')}</td><td data-align="end">{count(ward, 'AVAILABLE')}</td>
          <td><span className="status-chip" data-status={ward.active ? 'Success' : undefined}>{ward.active ? 'Active' : 'Closed'}</span></td>
          <td><div className="admin-actions">
            <Button variant="secondary" className="button--compact" disabled={blocked} onClick={() => onEdit(ward)}>Edit</Button>
            <Button variant="secondary" className="button--compact" disabled={blocked} onClick={() => onToggle(ward)}>{ward.active ? 'Close ward' : 'Reopen ward'}</Button>
          </div></td></tr>)}</tbody></table>
    </div></section>
}

function InventoryDialog({ draft, wards, service, facility, canListDepartments, onClose, onSaved }: {
  draft: Draft; wards: InventoryWard[]; service: WardInventoryService; facility?: FacilityService; canListDepartments: boolean; onClose: () => void; onSaved: () => string
}) {
  const ward = draft.type === 'ward' ? draft.ward : undefined
  const bed = draft.type === 'bed' ? draft.bed : undefined
  const [value, setValue] = useState(ward?.name ?? bed?.label ?? '')
  const [wardId, setWardId] = useState(draft.type === 'bed' ? draft.wardId : '')
  const [departmentId, setDepartmentId] = useState(ward?.departmentId ?? '')
  const [checked, setChecked] = useState(false)
  const action = useAction()
  const loadDepartments = useCallback((signal: AbortSignal) => facility!.departments(signal), [facility])
  const departments = useResource(ward && facility && canListDepartments ? loadDepartments : null)
  const text = value.trim()

  function save(event: FormEvent) {
    event.preventDefault()
    setChecked(true)
    if (!text || (draft.type === 'bed' && !wardId)) return
    void action.run(async signal => {
      if (draft.type === 'bed') { await service.saveBed({ id: bed?.id, wardId, label: text, version: bed?.version }, signal); return }
      if (!ward || text !== ward.name) await service.saveWard({ id: ward?.id, name: text, active: ward?.active }, signal)
      if (ward && facility && departmentId !== (ward.departmentId ?? '')) await facility.assignDepartment(ward.id, departmentId || null, signal)
    }, onSaved)
  }

  const noun = draft.type === 'ward' ? 'ward' : 'bed'
  const editing = Boolean(ward || bed)
  return <Dialog title={(editing ? 'Edit ' : 'Add ') + (noun === 'ward' ? 'Ward' : 'Bed')} onClose={onClose}>
    <form className="sprint-stack" onSubmit={save} noValidate>
      {action.error && <Alert tone="error">{action.error.message}</Alert>}
      <TextField label={noun === 'ward' ? 'Ward name' : 'Bed label'} required maxLength={noun === 'ward' ? 120 : 40} value={value} disabled={action.busy}
        error={checked && !text ? (noun === 'ward' ? 'Enter a ward name.' : 'Enter a bed label.') : undefined} onChange={event => setValue(event.target.value)} />
      {noun === 'bed' && <SelectField label="Ward" required value={wardId} disabled={action.busy} error={checked && !wardId ? 'Choose a ward.' : undefined}
        onChange={event => setWardId(event.target.value)}>
        <option value="">Select a ward</option>{wards.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
      </SelectField>}
      {ward && facility && !canListDepartments && <MissingPermission permissions={['viewDoctors']} subject="Changing the department of a ward" />}
      {ward && facility && <Resource resource={departments} loading="Loading departments…">{rows => <SelectField label="Department" value={departmentId}
        disabled={action.busy} onChange={event => setDepartmentId(event.target.value)}>
        <option value="">No department</option>{rows.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
      </SelectField>}</Resource>}
      <div className="dialog-actions"><Button variant="secondary" disabled={action.busy} onClick={onClose}>Cancel</Button>
        <Button type="submit" disabled={action.busy} loading={action.busy}>Save {noun}</Button></div>
    </form>
  </Dialog>
}

function BedStatusDialog({ bed, service, onClose, onSaved }: { bed: StatusBed; service: WardInventoryService; onClose: () => void; onSaved: () => string }) {
  const [status, setStatus] = useState<ManualBedStatus>(bed.status === 'OCCUPIED' ? 'CLEANING' : bed.status)
  const [reason, setReason] = useState(bed.reason ?? '')
  const [checked, setChecked] = useState(false)
  const action = useAction()
  const missing = status === 'OUT_OF_SERVICE' && !reason.trim()
  const unchanged = status === bed.status && (status !== 'OUT_OF_SERVICE' || reason.trim() === (bed.reason ?? ''))

  return <Dialog title={'Change Status of Bed ' + bed.label} description={'Current status: ' + bedStatusLabels[bed.status]} onClose={onClose}>
    <form className="sprint-stack" noValidate onSubmit={event => {
      event.preventDefault()
      setChecked(true)
      if (missing || unchanged) return
      void action.run(signal => service.setStatus(bed.id, status, status === 'OUT_OF_SERVICE' ? reason : '', signal), onSaved)
    }}>
      {action.error && <Alert tone="error">{action.error.message}</Alert>}
      <SelectField label="Bed status" value={status} disabled={action.busy} onChange={event => setStatus(event.target.value as ManualBedStatus)}>
        {manualBedStatuses.map(item => <option key={item} value={item}>{bedStatusLabels[item]}</option>)}</SelectField>
      {status === 'OUT_OF_SERVICE' && <TextField label="Reason" required maxLength={500} value={reason} disabled={action.busy}
        error={checked && missing ? 'Enter the reason this bed is under maintenance.' : undefined} onChange={event => setReason(event.target.value)} />}
      <div className="dialog-actions"><Button variant="secondary" disabled={action.busy} onClick={onClose}>Cancel</Button>
        <Button type="submit" disabled={action.busy || unchanged} loading={action.busy}>Apply bed status</Button></div>
    </form>
  </Dialog>
}

export function BedCleaningPage(props: Props) {
  return <WorkflowPage path={bedCleaningPath} demo={props.demo}>
    {props.service ? <CleaningQueue {...props} service={props.service} />
      : <Card className="sprint-stack"><h2>Beds waiting for cleaning</h2>
        <Alert>The cleaning queue and status updates require the bed management API.</Alert>
        <div><Button disabled>Mark as available</Button></div>
      </Card>}
  </WorkflowPage>
}

function CleaningQueue({ service, facility, demo, registerHeader }: Props & { service: WardInventoryService }) {
  const load = useCallback((signal: AbortSignal) => service.cleaning(signal), [service])
  const queue = useRefreshableResource(load, 'Bed cleaning queue', demo)
  const action = useAction()
  const { confirm } = useFeedback()
  const blocked = action.busy || queue.state.status !== 'success'
  const waiting = queue.lastSuccess?.data ?? []
  const finish = (bed: { id: string; label: string; wardName: string }) => confirm(
    { title: 'Mark bed available?', description: bed.wardName + ' · ' + bed.label, action: 'Mark as available' },
    () => void action.run(signal => service.finishCleaning(bed.id, signal), () => {
      queue.retry(); return (demo ? 'Demo: ' : '') + 'Bed marked available.'
    }))
  const finishButton = (bed: { id: string; label: string; wardName: string }): ReactNode =>
    <Button variant="secondary" disabled={blocked} aria-label={'Mark bed ' + bed.label + ' as available'} onClick={() => finish(bed)}>Mark as available</Button>
  return <>
    <section className="table-card" aria-labelledby="cleaning-queue">
      <div className="table-toolbar"><h2 id="cleaning-queue">Beds Waiting for Cleaning</h2>
        <RefreshControl label="Refresh cleaning queue" pending={queue.state.status === 'loading'} refreshing={queue.refreshing}
          lastSuccess={queue.lastSuccess} disabled={action.busy} onRefresh={queue.refresh} registerHeader={registerHeader} /></div>
      <Resource resource={queue.display} loading="Loading beds waiting for cleaning…">{beds => beds.length
        ? <div className="table-scroll" role="region" aria-labelledby="cleaning-queue" tabIndex={0}><table className="data-table"><thead><tr>
          <th scope="col">Bed</th><th scope="col">Ward</th><th scope="col">Waiting since</th><th scope="col">Action</th></tr></thead>
          <tbody>{beds.map(bed => <tr key={bed.id}><th scope="row">{bed.label}</th><td>{bed.wardName}</td>
            <td>{bed.waitingSince ? <time dateTime={bed.waitingSince}>{formatDateTime(bed.waitingSince)}</time> : '–'}</td><td>{finishButton(bed)}</td></tr>)}</tbody></table></div>
        : <p className="table-empty" role="status">No beds are waiting for cleaning.</p>}</Resource>
    </section>
    {facility && queue.lastSuccess && <section className="card sprint-stack" aria-labelledby="cleaning-map"><h2 id="cleaning-map">Cleaning Map</h2>
      <FacilityMapView service={facility} revision={queue.lastSuccess.timestamp} behavior={{ highlight: ['CLEANING'], detailed: false, bedActions: element => {
        const bed = waiting.find(item => item.id === element.bedId)
        return bed ? finishButton(bed) : null
      } }} /></section>}
  </>
}
