import { t } from '../i18n/language'
import { useCallback, useState, type FormEvent, type ReactNode } from 'react'
import { bedCleaningPath, roleLabels, wardManagementPath, wardOccupancyPath } from '../auth/routing'
import type { Role } from '../auth/types'
import { DateField } from '../components/DateField'
import { formatDateOnly } from '../components/dateOnly'
import { Dialog } from '../components/Dialog'
import { useFeedback } from '../components/FeedbackProvider'
import { MissingPermission } from '../components/MissingPermission'
import type { RegisterHeaderRefresh } from '../components/refresh'
import { RefreshControl, useRefreshableResource } from '../components/refreshFeedback'
import { formatDateTime, hospitalToday } from '../components/time'
import { useResource } from '../components/useResource'
import { Alert, Button, Card, Icon, IconButton, TextField } from '../components/ui'
import { FacilityMapView } from '../facility/FacilityMapView'
import { MapEditor } from '../facility/MapEditor'
import type { FacilityService } from '../facility/model'
import { WorkflowError } from '../sprintWorkflows/http'
import { Resource, SelectField, useAction, WorkflowPage } from '../sprintWorkflows/ui'
import { bedRows, BedTable } from './BedTable'
import { bedStatusLabels, manualBedStatuses, type InventoryBed, type InventoryWard, type MaintenanceBed, type MaintenancePlan, type ManualBedStatus, type WardInventoryService } from './inventory'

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
      : <Card className="sprint-stack"><h2>{t('Ward inventory')}</h2>
        <Alert>{t('Ward and bed management is unavailable. The server currently provides the occupancy census only.')}</Alert>
        <p><a href={'#' + wardOccupancyPath}>{t('View ward occupancy')}</a></p>
        <div className="admin-actions">
          {canManage && <><Button disabled>{t('Add ward')}</Button><Button disabled>{t('Add bed')}</Button></>}
          {canChangeStatus && <Button disabled>{t('Change bed status')}</Button>}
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
  const inventory = useRefreshableResource(load, t('Ward inventory'), demo)
  const action = useAction()
  const { confirm } = useFeedback()
  const blocked = action.busy || inventory.state.status !== 'success'
  const prefix = demo ? t('Demo:') + ' ' : ''
  // Harita, yatak listesi her yenilendiğinde aynı anda yenilenir.
  const revision = inventory.lastSuccess?.timestamp ?? 0
  const views: View[] = ['beds', ...(canManage ? ['wards' as const] : []), ...(facility ? ['map' as const] : []), ...(facility && canManage ? ['editor' as const] : [])]
  const reportDirty = useCallback((dirty: boolean) => { setMapDirty(dirty); onMapDirty?.(dirty) }, [onMapDirty])
  // US-24 (#361): maintenance worklist for staff who may change bed status; refreshed with the inventory.
  const loadMaintenance = useCallback((signal: AbortSignal) => service.maintenance!(signal), [service])
  const maintenance = useResource(canChangeStatus && service.maintenance ? loadMaintenance : null, revision)
  const maintenanceBeds = maintenance.state.status === 'success' ? maintenance.state.data : []
  const planOf = (bedId: string): MaintenancePlan | undefined => {
    const item = maintenanceBeds.find(bed => bed.id === bedId)
    return item && { responsibleId: item.responsibleId, dueOn: item.dueOn }
  }
  // Plan okunmadan form açılırsa boş plan gönderilir ve kayıtlı plan silinir.
  const planUnread = (status: InventoryBed['status']) => status === 'OUT_OF_SERVICE' && Boolean(service.maintenance) && maintenance.state.status !== 'success'
  function finishMaintenance(bed: MaintenanceBed, next: MaintenanceEnd) {
    confirm({ title: t('Finish maintenance?'), description: next === 'CLEANING' ? t('{0} · {1} will wait for cleaning.', bed.wardName, bed.label)
      : t('{0} · {1} becomes available again.', bed.wardName, bed.label), action: t('Finish maintenance') },
      () => void action.run(signal => service.setStatus(bed.id, next, '', signal), () => saved(t('Maintenance finished.'))))
  }

  function open(next: View) {
    if (next === view) return
    if (!mapDirty) { setView(next); return }
    confirm({ title: t('Leave the map editor?'), description: t('Changes to the floor plan that were not saved will be lost.'), action: t('Discard changes'), danger: true },
      () => setView(next))
  }
  function saved(message: string) { inventory.retry(); return prefix + message }

  function removeBed(bed: InventoryBed, wardName: string) {
    confirm({ title: t('Remove bed?'), description: t('Remove {0} from {1}.', bed.label, wardName), action: t('Remove bed'), danger: true },
      () => void action.run(signal => service.removeBed(bed.id, signal), () => saved(t('Bed removed.'))))
  }
  function toggleWard(ward: InventoryWard) {
    confirm({ title: ward.active ? t('Close ward?') : t('Reopen ward?'), description: ward.name, action: ward.active ? t('Close ward') : t('Reopen ward'), danger: ward.active },
      () => void action.run(signal => service.setWardActive(ward.id, !ward.active, signal, ward.name), () => saved(t('Ward status updated.'))))
  }

  return <>
    <div className="admin-heading-row">
      <div className="segmented" role="group" aria-label={t('View')}>{views.map(item =>
        <button key={item} type="button" aria-pressed={view === item} onClick={() => open(item)}>{t(viewLabels[item])}</button>)}</div>
      <div className="page-actions">
        {canManage && <><Button variant="secondary" disabled={blocked} onClick={() => setDraft({ type: 'ward' })}><Icon name="plus" /> {t('Add ward')}</Button>
          <Button disabled={blocked || !inventory.lastSuccess?.data.length} onClick={() => setDraft({ type: 'bed', wardId: '' })}><Icon name="plus" /> {t('Add bed')}</Button></>}
        <RefreshControl label={t('Refresh ward inventory')} pending={inventory.state.status === 'loading'} refreshing={inventory.refreshing}
          lastSuccess={inventory.lastSuccess} disabled={action.busy || mapDirty} onRefresh={() => { if (inventory.refresh()) setEditorRefresh(previous => previous + 1) }} registerHeader={registerHeader} />
      </div>
    </div>
    <Resource resource={inventory.display} loading={t('Loading ward inventory…')}>{wards => <>
      {view === 'beds' && <BedTable beds={bedRows(wards)} actions={bed => <div className="admin-actions">
        {canChangeStatus && <Button variant="secondary" className="button--compact" disabled={blocked || bed.status === 'OCCUPIED' || planUnread(bed.status)}
          title={bed.status === 'OCCUPIED' ? t('Discharge the patient to free this bed.') : undefined} onClick={() => setStatusBed(bed)}>{t('Change status')}</Button>}
        {canManage && <>
          <IconButton icon="edit" label={t('Edit or move bed {0}', bed.label)} disabled={blocked} onClick={() => setDraft({ type: 'bed', bed, wardId: bed.wardId })} />
          <IconButton icon="trash" label={t('Remove bed {0}', bed.label)} disabled={blocked || bed.status === 'OCCUPIED'} onClick={() => removeBed(bed, bed.wardName)} />
        </>}
      </div>} />}
      {view === 'beds' && canChangeStatus && service.maintenance && <MaintenanceTable resource={maintenance} blocked={blocked} onFinish={finishMaintenance} />}
      {view === 'wards' && <WardTable wards={wards} facility={facility} blocked={blocked} onEdit={ward => setDraft({ type: 'ward', ward })} onToggle={toggleWard} />}
      {view === 'map' && facility && <section className="card sprint-stack" aria-label={t('Floor map')}>
        <FacilityMapView service={facility} revision={revision} behavior={{ bedActions: element => {
          const status = element.bed?.status
          if (!canChangeStatus || !status || !element.bedId) return null
          return status === 'OCCUPIED' ? <p className="muted">{t('Discharge the patient to change this bed’s status.')}</p>
            : <Button variant="secondary" disabled={blocked || planUnread(status)} onClick={() => setStatusBed({ id: element.bedId!, label: element.label ?? '', status, reason: element.bed?.statusReason })}>
              {t('Change bed status')}</Button>
        } }} /></section>}
      {view === 'editor' && facility && <section className="card" aria-label={t('Map editor')}>
        {!canListDepartments ? <MissingPermission permissions={['viewDoctors']} subject={t('Editing the floor plan')} /> : <MapEditor service={facility} refresh={editorRefresh} wards={wards} onDirtyChange={reportDirty} onSaved={() => inventory.retry()}
          onCreateBed={async (wardId, label, signal) => { await service.saveBed({ wardId, label }, signal); inventory.retry() }} />}</section>}
      {!wards.length && view !== 'editor' && <p role="status">{t('No wards in the inventory.')}</p>}
      {draft && <InventoryDialog key={draft.type} draft={draft} wards={wards} service={service} facility={facility}
        canListDepartments={canListDepartments} onClose={() => setDraft(null)}
        onSaved={() => { setDraft(null); return saved(t('Ward inventory updated.')) }} />}
    </>}</Resource>
    {statusBed && <BedStatusDialog bed={statusBed} plan={planOf(statusBed.id)} service={service} onClose={() => setStatusBed(null)}
      onSaved={() => { setStatusBed(null); return saved(t('Bed status updated.')) }} />}
  </>
}

function WardTable({ wards, facility, blocked, onEdit, onToggle }: {
  wards: InventoryWard[]; facility?: FacilityService; blocked: boolean; onEdit: (ward: InventoryWard) => void; onToggle: (ward: InventoryWard) => void
}) {
  const count = (ward: InventoryWard, status: InventoryBed['status']) => ward.beds.filter(bed => bed.status === status).length
  return <section className="table-card" aria-labelledby="ward-table"><div className="table-toolbar"><h2 id="ward-table">{t('Wards')}</h2></div>
    <div className="table-scroll" role="region" aria-labelledby="ward-table" tabIndex={0}>
      <table className="data-table"><thead><tr><th scope="col">{t('Ward')}</th>{facility && <th scope="col">{t('Department')}</th>}<th scope="col" data-align="end">{t('Beds')}</th>
        <th scope="col" data-align="end">{t('Occupied')}</th><th scope="col" data-align="end">{t('Available|bed')}</th><th scope="col">{t('Status')}</th><th scope="col">{t('Actions')}</th></tr></thead>
        <tbody>{wards.map(ward => <tr key={ward.id}><th scope="row">{ward.name}</th>{facility && <td>{ward.department ?? t('Not assigned')}</td>}
          <td data-align="end">{ward.beds.length}</td><td data-align="end">{count(ward, 'OCCUPIED')}</td><td data-align="end">{count(ward, 'AVAILABLE')}</td>
          <td><span className="status-chip" data-status={ward.active ? 'Success' : undefined}>{ward.active ? t('Active') : t('Closed')}</span></td>
          <td><div className="admin-actions">
            <Button variant="secondary" className="button--compact" disabled={blocked} onClick={() => onEdit(ward)}>{t('Edit')}</Button>
            <Button variant="secondary" className="button--compact" disabled={blocked} onClick={() => onToggle(ward)}>{ward.active ? t('Close ward') : t('Reopen ward')}</Button>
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
  return <Dialog title={noun === 'ward' ? (editing ? t('Edit Ward') : t('Add Ward')) : editing ? t('Edit Bed') : t('Add Bed')} onClose={onClose}>
    <form className="sprint-stack" onSubmit={save} noValidate>
      {action.error && <Alert tone="error">{t(action.error.message)}</Alert>}
      <TextField label={noun === 'ward' ? t('Ward name') : t('Bed label')} required maxLength={noun === 'ward' ? 120 : 40} value={value} disabled={action.busy}
        error={checked && !text ? (noun === 'ward' ? t('Enter a ward name.') : t('Enter a bed label.')) : undefined} onChange={event => setValue(event.target.value)} />
      {noun === 'bed' && <SelectField label={t('Ward')} required value={wardId} disabled={action.busy} error={checked && !wardId ? t('Choose a ward.') : undefined}
        onChange={event => setWardId(event.target.value)}>
        <option value="">{t('Select a ward')}</option>{wards.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
      </SelectField>}
      {ward && facility && !canListDepartments && <MissingPermission permissions={['viewDoctors']} subject={t('Changing the department of a ward')} />}
      {ward && facility && <Resource resource={departments} loading={t('Loading departments…')}>{rows => <SelectField label={t('Department')} value={departmentId}
        disabled={action.busy} onChange={event => setDepartmentId(event.target.value)}>
        <option value="">{t('No department')}</option>{rows.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
      </SelectField>}</Resource>}
      <div className="dialog-actions"><Button variant="secondary" disabled={action.busy} onClick={onClose}>{t('Cancel')}</Button>
        <Button type="submit" disabled={action.busy} loading={action.busy}>{noun === 'ward' ? t('Save ward') : t('Save bed')}</Button></div>
    </form>
  </Dialog>
}

/** FR-24.7: biten bakımdan sonra yatak boş olur veya temizlik bekler. */
type MaintenanceEnd = 'AVAILABLE' | 'CLEANING'

function MaintenanceTable({ resource, blocked, onFinish }: {
  resource: ReturnType<typeof useResource<MaintenanceBed[]>>; blocked: boolean; onFinish: (bed: MaintenanceBed, next: MaintenanceEnd) => void
}) {
  return <section className="table-card" aria-labelledby="maintenance-worklist">
    <div className="table-toolbar"><h2 id="maintenance-worklist">{t('Beds under maintenance')}</h2></div>
    <Resource resource={resource} loading={t('Loading beds under maintenance…')}>{beds => beds.length
      ? <div className="table-scroll" role="region" aria-labelledby="maintenance-worklist" tabIndex={0}><table className="data-table"><thead><tr>
        <th scope="col">{t('Bed')}</th><th scope="col">{t('Ward')}</th><th scope="col">{t('Reason')}</th><th scope="col">{t('Since')}</th><th scope="col">{t('Responsible person')}</th>
        <th scope="col">{t('Expected end date')}</th><th scope="col">{t('Action')}</th></tr></thead>
        <tbody>{beds.map(bed => <tr key={bed.id}><th scope="row" style={{ whiteSpace: 'nowrap' }}>{bed.label}</th><td>{bed.wardName}</td><td>{bed.reason ?? '–'}</td>
          <td>{bed.since ? <time dateTime={bed.since}>{formatDateTime(bed.since)}</time> : '–'}</td>
          <td>{bed.responsibleName ? <>{bed.responsibleName}{bed.responsibleRole && <span className="muted"> · {t(roleLabels[bed.responsibleRole as Role] ?? bed.responsibleRole)}</span>}</> : <span className="muted">{t('Not assigned')}</span>}</td>
          <td>{bed.dueOn ? <>{formatDateOnly(bed.dueOn)}{bed.overdue && <> <span className="status-chip">{t('Overdue')}</span></>}</> : <span className="muted">{t('No date')}</span>}</td>
          <td><div className="admin-actions"><Button variant="secondary" className="button--compact" disabled={blocked} aria-label={t('Finish maintenance of bed {0}', bed.label)}
            onClick={() => onFinish(bed, 'AVAILABLE')}>{t('Finish maintenance')}</Button>
            <Button variant="secondary" className="button--compact" disabled={blocked} aria-label={t('Finish maintenance of bed {0} and send it to cleaning', bed.label)}
              onClick={() => onFinish(bed, 'CLEANING')}>{t('Send to cleaning')}</Button></div></td></tr>)}</tbody></table></div>
      : <p className="table-empty" role="status">{t('No beds are under maintenance.')}</p>}</Resource>
  </section>
}

function BedStatusDialog({ bed, plan, service, onClose, onSaved }: {
  bed: StatusBed; plan?: MaintenancePlan; service: WardInventoryService; onClose: () => void; onSaved: () => string
}) {
  const [status, setStatus] = useState<ManualBedStatus>(bed.status === 'OCCUPIED' ? 'CLEANING' : bed.status)
  const [reason, setReason] = useState(bed.reason ?? '')
  // US-24 (#361): who repairs the bed and by when; offered when the server lists the selectable staff.
  const [responsible, setResponsible] = useState(plan?.responsibleId ?? '')
  const [dueOn, setDueOn] = useState(plan?.dueOn ?? '')
  const [checked, setChecked] = useState(false)
  const action = useAction()
  const loadStaff = useCallback((signal: AbortSignal) => service.maintenanceStaff!(signal), [service])
  const staff = useResource(service.maintenanceStaff ? loadStaff : null)
  const planned = status === 'OUT_OF_SERVICE' && Boolean(service.maintenanceStaff)
  const today = hospitalToday()
  const missing = status === 'OUT_OF_SERVICE' && !reason.trim()
  const pastDate = planned && Boolean(dueOn) && dueOn !== (plan?.dueOn ?? '') && dueOn < today
  const unchanged = status === bed.status && (status !== 'OUT_OF_SERVICE' || (reason.trim() === (bed.reason ?? '')
    && responsible === (plan?.responsibleId ?? '') && dueOn === (plan?.dueOn ?? '')))

  return <Dialog title={t('Change Status of Bed {0}', bed.label)} description={t('Current status: {0}', t(bedStatusLabels[bed.status]))} onClose={onClose}>
    <form className="sprint-stack" noValidate onSubmit={event => {
      event.preventDefault()
      setChecked(true)
      if (missing || unchanged || pastDate) return
      void action.run(signal => service.setStatus(bed.id, status, status === 'OUT_OF_SERVICE' ? reason : '', signal,
        planned ? { responsibleId: responsible || undefined, dueOn: dueOn || undefined } : undefined), onSaved)
    }}>
      {action.error && <Alert tone="error">{t(action.error.message)}</Alert>}
      <SelectField label={t('Bed status')} value={status} disabled={action.busy} onChange={event => setStatus(event.target.value as ManualBedStatus)}>
        {manualBedStatuses.map(item => <option key={item} value={item}>{t(bedStatusLabels[item])}</option>)}</SelectField>
      {status === 'OUT_OF_SERVICE' && <TextField label={t('Reason')} required maxLength={500} value={reason} disabled={action.busy}
        error={checked && missing ? t('Enter the reason this bed is out of service.') : undefined} onChange={event => setReason(event.target.value)} />}
      {planned && <>
        <SelectField label={t('Responsible person')} value={responsible} disabled={action.busy || staff.state.status !== 'success'}
          onChange={event => setResponsible(event.target.value)}>
          <option value="">{staff.state.status === 'loading' ? t('Loading staff…') : t('Not assigned')}</option>
          {staff.state.status === 'success' && staff.state.data.map(person =>
            <option key={person.id} value={person.id}>{person.displayName} · {t(roleLabels[person.role as Role] ?? person.role)}</option>)}
        </SelectField>
        {staff.state.status === 'error' && <Alert tone="warning">{t('The staff list could not be loaded. The bed can still be saved without a responsible person.')}</Alert>}
        <DateField label={t('Expected end date')} value={dueOn} min={plan?.dueOn && plan.dueOn < today ? plan.dueOn : today} today={today}
          disabled={action.busy} error={checked && pastDate ? t('The expected end date can’t be in the past.') : undefined} onValueChange={setDueOn} />
      </>}
      <div className="dialog-actions"><Button variant="secondary" disabled={action.busy} onClick={onClose}>{t('Cancel')}</Button>
        <Button type="submit" disabled={action.busy || unchanged} loading={action.busy}>{t('Apply bed status')}</Button></div>
    </form>
  </Dialog>
}

export function BedCleaningPage(props: Props) {
  return <WorkflowPage path={bedCleaningPath} demo={props.demo}>
    {props.service ? <CleaningQueue {...props} service={props.service} />
      : <Card className="sprint-stack"><h2>{t('Beds waiting for cleaning')}</h2>
        <Alert>{t('The cleaning queue and status updates require the bed management API.')}</Alert>
        <div><Button disabled>{t('Mark as available')}</Button></div>
      </Card>}
  </WorkflowPage>
}

function CleaningQueue({ service, facility, demo, registerHeader }: Props & { service: WardInventoryService }) {
  const load = useCallback((signal: AbortSignal) => service.cleaning(signal), [service])
  const queue = useRefreshableResource(load, t('Bed cleaning queue'), demo)
  const action = useAction()
  const { confirm } = useFeedback()
  const blocked = action.busy || queue.state.status !== 'success'
  const waiting = queue.lastSuccess?.data ?? []
  const finish = (bed: { id: string; label: string; wardName: string }) => confirm(
    { title: t('Mark bed available?'), description: bed.wardName + ' · ' + bed.label, action: t('Mark as available') },
    () => void action.run(signal => service.finishCleaning(bed.id, signal), () => {
      queue.retry(); return (demo ? t('Demo: Bed marked available.') : t('Bed marked available.'))
    }, failure => { if (failure instanceof WorkflowError && failure.code === 'BED_STATUS_CONFLICT') queue.retry() }))
  const finishButton = (bed: { id: string; label: string; wardName: string }): ReactNode =>
    <Button variant="secondary" disabled={blocked} aria-label={t('Mark bed {0} as available', bed.label)} onClick={() => finish(bed)}>{t('Mark as available')}</Button>
  return <>
    <section className="table-card" aria-labelledby="cleaning-queue">
      <div className="table-toolbar"><h2 id="cleaning-queue">{t('Beds Waiting for Cleaning')}</h2>
        <RefreshControl label={t('Refresh cleaning queue')} pending={queue.state.status === 'loading'} refreshing={queue.refreshing}
          lastSuccess={queue.lastSuccess} disabled={action.busy} onRefresh={queue.refresh} registerHeader={registerHeader} /></div>
      <Resource resource={queue.display} loading={t('Loading beds waiting for cleaning…')}>{beds => beds.length
        ? <div className="table-scroll" role="region" aria-labelledby="cleaning-queue" tabIndex={0}><table className="data-table"><thead><tr>
          <th scope="col">{t('Bed')}</th><th scope="col">{t('Ward')}</th><th scope="col">{t('Waiting since')}</th><th scope="col">{t('Action')}</th></tr></thead>
          <tbody>{beds.map(bed => <tr key={bed.id}><th scope="row">{bed.label}</th><td>{bed.wardName}</td>
            <td>{bed.waitingSince ? <time dateTime={bed.waitingSince}>{formatDateTime(bed.waitingSince)}</time> : '–'}</td><td>{finishButton(bed)}</td></tr>)}</tbody></table></div>
        : <p className="table-empty" role="status">{t('No beds are waiting for cleaning.')}</p>}</Resource>
    </section>
    {facility && queue.lastSuccess && <section className="card sprint-stack" aria-labelledby="cleaning-map"><h2 id="cleaning-map">{t('Cleaning Map')}</h2>
      <FacilityMapView service={facility} revision={queue.lastSuccess.timestamp} behavior={{ highlight: ['CLEANING'], detailed: false, bedActions: element => {
        const bed = waiting.find(item => item.id === element.bedId)
        return bed ? finishButton(bed) : null
      } }} /></section>}
  </>
}
