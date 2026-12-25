import { t } from '../i18n/language'
import { useCallback, useMemo, useState, type ReactNode } from 'react'
import type { PatientChoice } from '../appointments/model'
import '../appointments/appointments.css'
import { admissionsPath, wardOccupancyPath } from '../auth/routing'
import { Pagination, SortHeader, useTable, type Sort } from '../components/DataTable'
import { Dialog } from '../components/Dialog'
import { useFeedback } from '../components/FeedbackProvider'
import type { RegisterHeaderRefresh } from '../components/refresh'
import { MissingPermission } from '../components/MissingPermission'
import { RefreshControl, useHeaderRefresh, useRefreshableResource } from '../components/refreshFeedback'
import { formatDateTime } from '../components/time'
import { useResource } from '../components/useResource'
import { Alert, Button, Card, Icon, TextField } from '../components/ui'
import { FacilityMapView } from '../facility/FacilityMapView'
import type { FacilityService } from '../facility/model'
import { PatientPicker } from '../patients/PatientPicker'
import { WorkflowError } from '../sprintWorkflows/http'
import { Resource, SelectField, TextArea, useAction, WorkflowPage } from '../sprintWorkflows/ui'
import { maxAdmissionReason, maxDischargeSummary, type Admission, type AdmissionPhysician, type AdmissionsService } from './model'

type Column = 'patientName' | 'wardName' | 'bedLabel' | 'responsiblePhysicianName' | 'admittedAt' | 'dischargedAt'
const readColumn = (row: Admission, column: Column) => column.endsWith('At') ? Date.parse(row[column] ?? '') || null : row[column] ?? null
const newest: Sort<Column> = { column: 'admittedAt', descending: true }

export function AdmissionsPage({ service, facility, demo, canManage, canViewBeds = true, registerHeader }: {
  service: AdmissionsService | null; facility?: FacilityService; demo: boolean; canManage: boolean; canViewBeds?: boolean; registerHeader?: RegisterHeaderRefresh
}) {
  return <WorkflowPage path={admissionsPath} demo={demo}>
    {service ? <AdmissionsWorkflow service={service} facility={facility} canManage={canManage} canViewBeds={canViewBeds} demo={demo} registerHeader={registerHeader} />
      : <>
        {canManage && <Card className="sprint-stack"><h2>{t('Admit a Patient')}</h2>
          <div className="admin-filters">
            <TextField label={t('Patient search')} type="search" disabled />
            <SelectField label={t('Ward')} value="" disabled><option value="">{t('Unavailable')}</option></SelectField>
            <SelectField label={t('Available bed')} value="" disabled><option value="">{t('Unavailable')}</option></SelectField>
            <div className="admin-actions"><Button disabled>{t('Admit patient')}</Button></div>
          </div>
        </Card>}
        <Card className="sprint-stack"><h2 id="admissions-unavailable">{t('Current admissions')}</h2>
          <Alert>{t('Inpatient admissions and discharge are unavailable for this sign-in.')}</Alert>
          {canManage && <div><Button disabled>{t('Discharge patient')}</Button></div>}
          <p><a href={'#' + wardOccupancyPath}>{t('View ward occupancy')}</a> {t('for the current bed census.')}</p>
        </Card>
      </>}
  </WorkflowPage>
}

function AdmissionsWorkflow({ service, facility, canManage, canViewBeds, demo, registerHeader }: {
  service: AdmissionsService; facility?: FacilityService; canManage: boolean; canViewBeds: boolean; demo: boolean; registerHeader?: RegisterHeaderRefresh
}) {
  const [patient, setPatient] = useState<PatientChoice | null>(null)
  const [wardId, setWardId] = useState('')
  const [bedId, setBedId] = useState('')
  const [revision, setRevision] = useState(0)
  // #361 (US-23): reason and responsible physician with the admission, summary with the discharge.
  const detailed = Boolean(service.physicians && service.updateDetails)
  const [reason, setReason] = useState('')
  const [physicianId, setPhysicianId] = useState('')
  const [checked, setChecked] = useState(false)
  const [discharging, setDischarging] = useState<Pick<Admission, 'id' | 'patientName' | 'bedLabel'> | null>(null)
  const [editing, setEditing] = useState<Admission | null>(null)
  const loadPhysicians = useCallback((signal: AbortSignal) => service.physicians!(signal), [service])
  const physicians = useResource(canManage && detailed ? loadPhysicians : null)
  const physicianChoices = physicians.state.status === 'success' ? physicians.state.data : []
  const action = useAction()
  const { confirm } = useFeedback()
  const loadAdmissions = useCallback((signal: AbortSignal) => service.list(signal), [service])
  const loadBeds = useCallback((signal: AbortSignal) => service.availableBeds(signal), [service])
  // Boş yatak listesi doluluk iznine bağlıdır (GET /wards).
  const canAdmit = canManage && canViewBeds
  const beds = useResource(canAdmit ? loadBeds : null, revision)
  const admissions = useRefreshableResource(loadAdmissions, t('Admissions'), demo, revision, [beds])
  // Harita, elle yenilemede listeyle birlikte yeniden okunur.
  const [mapRefresh, setMapRefresh] = useState(0)
  function manualRefresh() { if (admissions.refresh()) setMapRefresh(previous => previous + 1) }
  // İlk yükleme başarısız olsa da ortak Refresh yeniden dener.
  useHeaderRefresh(registerHeader, manualRefresh, admissions.loading || action.busy, admissions.refreshing)
  const prefix = demo ? t('Demo:') + ' ' : ''
  const refresh = () => setRevision(previous => previous + 1)
  const choices = beds.lastSuccess?.data ?? []
  const wards = [...new Map(choices.flatMap(bed => bed.wardId && bed.wardName ? [[bed.wardId, bed.wardName] as const] : [])).entries()]
  const selectable = wards.length ? choices.filter(bed => !wardId || bed.wardId === wardId) : choices
  const selectedBed = selectable.find(bed => bed.id === bedId)
  const checking = beds.state.status === 'loading'

  function reconcile(error: unknown) {
    if (error instanceof WorkflowError && ['BED_NOT_AVAILABLE', 'ADMISSION_STATE_CONFLICT'].includes(error.code)) {
      setBedId('')
      refresh()
    }
  }

  const reasonMissing = detailed && !reason.trim()
  const physicianMissing = detailed && !physicianChoices.some(item => item.id === physicianId)
  function admit() {
    if (!patient || !selectedBed) return
    setChecked(true)
    if (reasonMissing || physicianMissing) return
    const details = detailed ? { reason, responsiblePhysicianId: physicianId } : undefined
    void action.run(signal => service.admit(patient.id, selectedBed.id, signal, details), saved => {
      setBedId(''); setPatient(null); setReason(''); setPhysicianId(''); setChecked(false); refresh()
      return t('{0}Patient admitted to {1} · {2}.', prefix, saved.wardName, saved.bedLabel)
    }, reconcile)
  }

  function discharge(row: Pick<Admission, 'id' | 'patientName' | 'bedLabel'>) {
    if (action.pending()) return
    // #361: the discharge summary is required, so the discharge asks for it in its own dialog.
    if (detailed) { setDischarging(row); return }
    confirm({ title: t('Discharge patient?'), description: t('Discharge {0} from bed {1}. The bed will wait for cleaning.', row.patientName, row.bedLabel),
      action: t('Discharge patient'), danger: true }, () => void action.run(signal => service.discharge(row.id, signal), saved => {
      refresh()
      return (saved.dischargedAt ? t('{0}Patient discharged on {1}. The bed is waiting for cleaning.', prefix, formatDateTime(saved.dischargedAt)) : t('{0}Patient discharged. The bed is waiting for cleaning.', prefix))
    }, reconcile))
  }

  return <>
    {canManage && !canViewBeds && <MissingPermission permissions={['viewWardDemo']} subject={t('Admitting a patient')} />}
    {canAdmit && <Card className="sprint-stack"><h2>{t('Admit a Patient')}</h2>
      <section className="booking-step" aria-labelledby="admit-patient"><h3 id="admit-patient">{t('1. Patient')}</h3>
        <PatientPicker service={service} selected={patient} onSelect={setPatient} disabled={action.busy} /></section>
      <form className="booking-step" aria-labelledby="admit-bed" noValidate onSubmit={event => { event.preventDefault(); admit() }}>
        <h3 id="admit-bed">{t('2. Bed')}</h3>
        {beds.state.status === 'error' ? <Resource resource={beds}>{() => null}</Resource>
          : beds.state.status === 'success' && !choices.length ? <p role="status">{t('No beds are available in active wards.')}</p>
          : <div className="booking-fields">
            {wards.length > 0 && <SelectField label={t('Ward')} value={wardId} disabled={action.busy} onChange={event => { setWardId(event.target.value); setBedId('') }}>
              <option value="">{t('All wards')}</option>{wards.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</SelectField>}
            <SelectField label={t('Available bed')} value={selectedBed?.id ?? ''} disabled={action.busy || checking || !selectable.length} onChange={event => setBedId(event.target.value)}>
              <option value="">{checking ? t('Checking available beds…') : t('Select a bed')}</option>
              {selectable.map(bed => <option key={bed.id} value={bed.id}>{bed.name}</option>)}</SelectField>
          </div>}
        {facility && <p className="field-hint">{t('You can also select an available bed on the map.')}</p>}
        {detailed && <>
          <h3 id="admit-details">{t('3. Admission details')}</h3>
          <div className="booking-fields">
            <PhysicianSelect resource={physicians} value={physicianId} disabled={action.busy} onChange={setPhysicianId}
              error={checked && physicianMissing ? t('Select the responsible physician.') : undefined} />
          </div>
          <TextArea label={t('Reason for admission')} rows={3} maxLength={maxAdmissionReason} required value={reason} disabled={action.busy}
            error={checked && reasonMissing ? t('Enter the reason for the admission.') : undefined} onChange={event => setReason(event.target.value)} />
        </>}
        <div className="booking-actions">
          {patient && selectedBed && <p className="muted">{patient.name} · {selectedBed.name}</p>}
          <Button type="submit" disabled={!patient || !selectedBed || action.busy} loading={action.busy}>{t('Admit patient')}</Button>
        </div>
      </form>
    </Card>}
    {facility && <Card className="sprint-stack"><h2>{canAdmit ? t('Select a Bed on the Map') : t('Bed Map')}</h2>
      <FacilityMapView service={facility} revision={revision + mapRefresh} behavior={{
        detailed: canViewBeds, ...(canAdmit ? { highlight: ['AVAILABLE'], pick: { bedId, canPick: element => element.bed?.status === 'AVAILABLE' && choices.some(bed => bed.id === element.bedId),
          onPick: element => { setWardId(element.wardId ?? ''); setBedId(element.bedId ?? '') } } } : {}),
        bedActions: element => canAdmit && element.bedId && element.bedId === bedId ? <p className="picked-bed" role="status"><Icon name="check" /> {t('Selected for this admission.')}</p> : null,
        admissionActions: bed => canManage ? <Button variant="secondary" disabled={action.busy}
          onClick={() => discharge({ id: bed.admission!.id, patientName: bed.admission!.patientName, bedLabel: bed.label })}>{t('Discharge patient')}</Button> : null,
      }} /></Card>}
    <Resource resource={admissions.display} loading={t('Loading admissions…')}>{rows => <AdmissionTable rows={rows}
      busy={action.busy || admissions.state.status === 'loading'} onDischarge={canManage ? discharge : undefined}
      showPhysician={detailed || rows.some(row => row.responsiblePhysicianName)} onEdit={canManage && detailed ? setEditing : undefined}
      toolbar={<RefreshControl label={t('Refresh admissions')} pending={admissions.loading}
        refreshing={admissions.refreshing} lastSuccess={admissions.lastSuccess} disabled={action.busy}
        onRefresh={manualRefresh} />} />}</Resource>
    {discharging && <DischargeDialog admission={discharging} service={service} onClose={() => setDischarging(null)} onSaved={saved => {
      setDischarging(null); refresh()
      return (saved.dischargedAt ? t('{0}Patient discharged on {1}. The bed is waiting for cleaning.', prefix, formatDateTime(saved.dischargedAt)) : t('{0}Patient discharged. The bed is waiting for cleaning.', prefix))
    }} onConflict={reconcile} />}
    {editing && <DetailsDialog admission={editing} service={service} physicians={physicians} onClose={() => setEditing(null)}
      onSaved={() => { setEditing(null); refresh(); return prefix + t('Admission details updated.') }} onConflict={reconcile} />}
  </>
}

function PhysicianSelect({ resource, value, disabled, error, onChange }: {
  resource: ReturnType<typeof useResource<AdmissionPhysician[]>>; value: string; disabled: boolean; error?: string; onChange: (id: string) => void
}) {
  const choices = resource.state.status === 'success' ? resource.state.data : []
  return <>
    <SelectField label={t('Responsible physician')} required value={value} disabled={disabled || resource.state.status !== 'success'} error={error}
      onChange={event => onChange(event.target.value)}>
      <option value="">{resource.state.status === 'loading' ? t('Loading physicians…') : t('Select a physician')}</option>
      {choices.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
    </SelectField>
    {resource.state.status === 'error' && <Resource resource={resource}>{() => null}</Resource>}
  </>
}

function DischargeDialog({ admission, service, onClose, onSaved, onConflict }: {
  admission: Pick<Admission, 'id' | 'patientName' | 'bedLabel'>; service: AdmissionsService; onClose: () => void
  onSaved: (saved: Admission) => string; onConflict: (error: unknown) => void
}) {
  const [summary, setSummary] = useState('')
  const [checked, setChecked] = useState(false)
  const action = useAction()
  const missing = !summary.trim()
  return <Dialog title={t('Discharge patient?')} description={t('Discharge {0} from bed {1}. The bed will wait for cleaning.', admission.patientName, admission.bedLabel)} onClose={onClose}>
    <form className="sprint-stack" noValidate onSubmit={event => {
      event.preventDefault()
      setChecked(true)
      if (missing) return
      void action.run(signal => service.discharge(admission.id, signal, summary), onSaved, onConflict)
    }}>
      {action.error && <Alert tone="error">{t(action.error.message)}</Alert>}
      <TextArea label={t('Discharge summary')} rows={5} maxLength={maxDischargeSummary} required value={summary} disabled={action.busy}
        error={checked && missing ? t('Enter the discharge summary.') : undefined} onChange={event => setSummary(event.target.value)} />
      <div className="dialog-actions"><Button variant="secondary" disabled={action.busy} onClick={onClose}>{t('Cancel')}</Button>
        <Button type="submit" variant="danger" disabled={action.busy} loading={action.busy}>{t('Discharge patient')}</Button></div>
    </form>
  </Dialog>
}

function DetailsDialog({ admission, service, physicians, onClose, onSaved, onConflict }: {
  admission: Admission; service: AdmissionsService; physicians: ReturnType<typeof useResource<AdmissionPhysician[]>>
  onClose: () => void; onSaved: () => string; onConflict: (error: unknown) => void
}) {
  const [reason, setReason] = useState(admission.reason ?? '')
  const [physicianId, setPhysicianId] = useState(admission.responsiblePhysicianId ?? '')
  const [checked, setChecked] = useState(false)
  const action = useAction()
  const choices = physicians.state.status === 'success' ? physicians.state.data : []
  const reasonMissing = !reason.trim()
  // A recorded physician whose account was closed may be kept; a new choice must come from the list.
  const physicianMissing = !physicianId || (physicianId !== admission.responsiblePhysicianId && !choices.some(item => item.id === physicianId))
  const unchanged = reason.trim() === (admission.reason ?? '') && physicianId === (admission.responsiblePhysicianId ?? '')
  return <Dialog title={t('Admission details')} description={admission.patientName + ' · ' + admission.wardName + ' · ' + admission.bedLabel} onClose={onClose}>
    <form className="sprint-stack" noValidate onSubmit={event => {
      event.preventDefault()
      setChecked(true)
      if (reasonMissing || physicianMissing || unchanged) return
      void action.run(signal => service.updateDetails!(admission.id, { reason, responsiblePhysicianId: physicianId }, signal), onSaved, onConflict)
    }}>
      {action.error && <Alert tone="error">{t(action.error.message)}</Alert>}
      <PhysicianSelect resource={physicians} value={physicianId} disabled={action.busy} onChange={setPhysicianId}
        error={checked && physicianMissing ? t('Select the responsible physician.') : undefined} />
      {admission.responsiblePhysicianId && !choices.some(item => item.id === admission.responsiblePhysicianId) && physicians.state.status === 'success'
        && <p className="field-hint">{t('Current physician: {0}', admission.responsiblePhysicianName ?? '–')}</p>}
      <TextArea label={t('Reason for admission')} rows={3} maxLength={maxAdmissionReason} required value={reason} disabled={action.busy}
        error={checked && reasonMissing ? t('Enter the reason for the admission.') : undefined} onChange={event => setReason(event.target.value)} />
      <div className="dialog-actions"><Button variant="secondary" disabled={action.busy} onClick={onClose}>{t('Cancel')}</Button>
        <Button type="submit" disabled={action.busy || unchanged} loading={action.busy}>{t('Save details')}</Button></div>
    </form>
  </Dialog>
}

function AdmissionTable({ rows, onDischarge, onEdit, showPhysician, busy, toolbar }: {
  rows: Admission[]; onDischarge?: (row: Admission) => void; onEdit?: (row: Admission) => void; showPhysician: boolean; busy: boolean; toolbar: ReactNode
}) {
  const [showDischarged, setDischarged] = useState(false)
  const [text, setText] = useState('')
  const current = rows.filter(row => !row.dischargedAt).length
  const discharged = showDischarged && current < rows.length
  const shown = useMemo(() => {
    const query = text.trim().toLocaleLowerCase('tr-TR')
    return rows.filter(row => Boolean(row.dischargedAt) === discharged
      && (!query || [row.patientName, row.wardName, row.bedLabel, row.responsiblePhysicianName ?? ''].some(value => value.toLocaleLowerCase('tr-TR').includes(query))))
  }, [rows, discharged, text])
  const table = useTable(shown, newest, readColumn)
  const title = discharged ? t('Discharged Patients') : t('Current Admissions')
  return <section className="table-card" aria-labelledby="admissions-list">
    <div className="table-toolbar"><h2 id="admissions-list">{title}</h2>
      {/* Sunucu yalnızca açık yatışları döndürür; taburcu listesi yalnızca kayıt varsa sunulur. */}
      {current < rows.length && <div className="segmented" role="group" aria-label={t('Admission status')}>
        <button type="button" aria-pressed={!discharged} onClick={() => setDischarged(false)}>{t('Current ({0})', current)}</button>
        <button type="button" aria-pressed={discharged} onClick={() => setDischarged(true)}>{t('Discharged ({0})', rows.length - current)}</button>
      </div>}
      <label className="search-field"><span className="sr-only">{t('Search admissions')}</span><Icon name="search" />
        <input className="text-field" type="search" placeholder={t('Patient, ward or bed')} value={text} onChange={event => setText(event.target.value)} /></label>
      {toolbar}
    </div>
    <div className="table-scroll" role="region" aria-labelledby="admissions-list" tabIndex={0}>
      <table className="data-table admission-table"><thead><tr>
        <SortHeader column="patientName" sort={table.sort} onSort={table.setSort}>{t('Patient')}</SortHeader>
        <SortHeader column="wardName" sort={table.sort} onSort={table.setSort}>{t('Ward')}</SortHeader>
        <SortHeader column="bedLabel" sort={table.sort} onSort={table.setSort}>{t('Bed')}</SortHeader>
        {showPhysician && <SortHeader column="responsiblePhysicianName" sort={table.sort} onSort={table.setSort}>{t('Responsible physician')}</SortHeader>}
        <SortHeader column="admittedAt" sort={table.sort} onSort={table.setSort}>{t('Admitted')}</SortHeader>
        {discharged && <SortHeader column="dischargedAt" sort={table.sort} onSort={table.setSort}>{t('Discharged')}</SortHeader>}
        {onDischarge && !discharged && <th scope="col">{t('Action')}</th>}
      </tr></thead><tbody>{table.rows.map(row => <tr key={row.id}>
        <th scope="row">{row.patientName}</th><td>{row.wardName}</td><td>{row.bedLabel}</td>
        {showPhysician && <td>{row.responsiblePhysicianName ?? <span className="muted">{t('Not recorded')}</span>}</td>}
        <td><time dateTime={row.admittedAt}>{formatDateTime(row.admittedAt)}</time></td>
        {discharged && <td>{row.dischargedAt && <time dateTime={row.dischargedAt}>{formatDateTime(row.dischargedAt)}</time>}</td>}
        {onDischarge && !discharged && <td><div className="admin-actions">
          {onEdit && <Button variant="secondary" className="button--compact" disabled={busy} onClick={() => onEdit(row)}
            aria-label={t('Edit admission details of {0}', row.patientName)}>{t('Edit details')}</Button>}
          <Button variant="secondary" className="button--compact" disabled={busy} onClick={() => onDischarge(row)}
            aria-label={t('Discharge {0}', row.patientName)}>{t('Discharge')}</Button></div></td>}
      </tr>)}</tbody></table>
      {!shown.length && <p className="table-empty" role="status">{text.trim() ? t('No admissions match this search.')
        : discharged ? t('No patients have been discharged.') : t('No patients are currently admitted.')}</p>}
    </div>
    {shown.length > 10 && <Pagination {...table.pagination} />}
  </section>
}
