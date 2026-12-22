import { useCallback, useMemo, useState, type ReactNode } from 'react'
import type { PatientChoice } from '../appointments/model'
import '../appointments/appointments.css'
import { admissionsPath, wardOccupancyPath } from '../auth/routing'
import { Pagination, SortHeader, useTable, type Sort } from '../components/DataTable'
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
import { Resource, SelectField, useAction, WorkflowPage } from '../sprintWorkflows/ui'
import type { Admission, AdmissionsService } from './model'

type Column = 'patientName' | 'wardName' | 'bedLabel' | 'admittedAt' | 'dischargedAt'
const readColumn = (row: Admission, column: Column) => column.endsWith('At') ? Date.parse(row[column] ?? '') || null : row[column] ?? null
const newest: Sort<Column> = { column: 'admittedAt', descending: true }

export function AdmissionsPage({ service, facility, demo, canManage, canViewBeds = true, registerHeader }: {
  service: AdmissionsService | null; facility?: FacilityService; demo: boolean; canManage: boolean; canViewBeds?: boolean; registerHeader?: RegisterHeaderRefresh
}) {
  return <WorkflowPage path={admissionsPath} demo={demo}>
    {service ? <AdmissionsWorkflow service={service} facility={facility} canManage={canManage} canViewBeds={canViewBeds} demo={demo} registerHeader={registerHeader} />
      : <>
        {canManage && <Card className="sprint-stack"><h2>Admit a Patient</h2>
          <div className="admin-filters">
            <TextField label="Patient search" type="search" disabled />
            <SelectField label="Ward" value="" disabled><option value="">Unavailable</option></SelectField>
            <SelectField label="Available bed" value="" disabled><option value="">Unavailable</option></SelectField>
            <div className="admin-actions"><Button disabled>Admit patient</Button></div>
          </div>
        </Card>}
        <Card className="sprint-stack"><h2 id="admissions-unavailable">Current admissions</h2>
          <Alert>Inpatient admissions and discharge are unavailable for this sign-in.</Alert>
          {canManage && <div><Button disabled>Discharge patient</Button></div>}
          <p><a href={'#' + wardOccupancyPath}>View ward occupancy</a> for the current bed census.</p>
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
  const action = useAction()
  const { confirm } = useFeedback()
  const loadAdmissions = useCallback((signal: AbortSignal) => service.list(signal), [service])
  const loadBeds = useCallback((signal: AbortSignal) => service.availableBeds(signal), [service])
  // Boş yatak listesi doluluk iznine bağlıdır (GET /wards).
  const canAdmit = canManage && canViewBeds
  const beds = useResource(canAdmit ? loadBeds : null, revision)
  const admissions = useRefreshableResource(loadAdmissions, 'Admissions', demo, revision, [beds])
  // Harita, elle yenilemede listeyle birlikte yeniden okunur.
  const [mapRefresh, setMapRefresh] = useState(0)
  function manualRefresh() { if (admissions.refresh()) setMapRefresh(previous => previous + 1) }
  // İlk yükleme başarısız olsa da ortak Refresh yeniden dener.
  useHeaderRefresh(registerHeader, manualRefresh, admissions.loading || action.busy, admissions.refreshing)
  const prefix = demo ? 'Demo: ' : ''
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

  function admit() {
    if (!patient || !selectedBed) return
    void action.run(signal => service.admit(patient.id, selectedBed.id, signal), saved => {
      setBedId(''); setPatient(null); refresh()
      return prefix + 'Patient admitted to ' + saved.wardName + ' · ' + saved.bedLabel + '.'
    }, reconcile)
  }

  function discharge(row: Pick<Admission, 'id' | 'patientName' | 'bedLabel'>) {
    if (action.pending()) return
    confirm({ title: 'Discharge patient?', description: 'Discharge ' + row.patientName + ' from bed ' + row.bedLabel + '.'
      + ' The bed will wait for cleaning.',
      action: 'Discharge patient', danger: true }, () => void action.run(signal => service.discharge(row.id, signal), saved => {
      refresh()
      return prefix + 'Patient discharged' + (saved.dischargedAt ? ' on ' + formatDateTime(saved.dischargedAt) : '')
        + '. The bed is waiting for cleaning.'
    }, reconcile))
  }

  return <>
    {canManage && !canViewBeds && <MissingPermission permissions={['viewWardDemo']} subject="Admitting a patient" />}
    {canAdmit && <Card className="sprint-stack"><h2>Admit a Patient</h2>
      <section className="booking-step" aria-labelledby="admit-patient"><h3 id="admit-patient">1. Patient</h3>
        <PatientPicker service={service} selected={patient} onSelect={setPatient} disabled={action.busy} /></section>
      <form className="booking-step" aria-labelledby="admit-bed" onSubmit={event => { event.preventDefault(); admit() }}>
        <h3 id="admit-bed">2. Bed</h3>
        {beds.state.status === 'error' ? <Resource resource={beds}>{() => null}</Resource>
          : beds.state.status === 'success' && !choices.length ? <p role="status">No beds are available in active wards.</p>
          : <div className="booking-fields">
            {wards.length > 0 && <SelectField label="Ward" value={wardId} disabled={action.busy} onChange={event => { setWardId(event.target.value); setBedId('') }}>
              <option value="">All wards</option>{wards.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</SelectField>}
            <SelectField label="Available bed" value={selectedBed?.id ?? ''} disabled={action.busy || checking || !selectable.length} onChange={event => setBedId(event.target.value)}>
              <option value="">{checking ? 'Checking available beds…' : 'Select a bed'}</option>
              {selectable.map(bed => <option key={bed.id} value={bed.id}>{bed.name}</option>)}</SelectField>
          </div>}
        {facility && <p className="field-hint">You can also select an available bed on the map.</p>}
        <div className="booking-actions">
          {patient && selectedBed && <p className="muted">{patient.name} · {selectedBed.name}</p>}
          <Button type="submit" disabled={!patient || !selectedBed || action.busy} loading={action.busy}>Admit patient</Button>
        </div>
      </form>
    </Card>}
    {facility && <Card className="sprint-stack"><h2>{canAdmit ? 'Select a Bed on the Map' : 'Bed Map'}</h2>
      <FacilityMapView service={facility} revision={revision + mapRefresh} behavior={{
        detailed: canViewBeds, ...(canAdmit ? { highlight: ['AVAILABLE'], pick: { bedId, canPick: element => element.bed?.status === 'AVAILABLE' && choices.some(bed => bed.id === element.bedId),
          onPick: element => { setWardId(element.wardId ?? ''); setBedId(element.bedId ?? '') } } } : {}),
        bedActions: element => canAdmit && element.bedId && element.bedId === bedId ? <p className="picked-bed" role="status"><Icon name="check" /> Selected for this admission.</p> : null,
        admissionActions: bed => canManage ? <Button variant="secondary" disabled={action.busy}
          onClick={() => discharge({ id: bed.admission!.id, patientName: bed.admission!.patientName, bedLabel: bed.label })}>Discharge patient</Button> : null,
      }} /></Card>}
    <Resource resource={admissions.display} loading="Loading admissions…">{rows => <AdmissionTable rows={rows}
      busy={action.busy || admissions.state.status === 'loading'} onDischarge={canManage ? discharge : undefined}
      toolbar={<RefreshControl label="Refresh admissions" pending={admissions.loading}
        refreshing={admissions.refreshing} lastSuccess={admissions.lastSuccess} disabled={action.busy}
        onRefresh={manualRefresh} />} />}</Resource>
  </>
}

function AdmissionTable({ rows, onDischarge, busy, toolbar }: {
  rows: Admission[]; onDischarge?: (row: Admission) => void; busy: boolean; toolbar: ReactNode
}) {
  const [showDischarged, setDischarged] = useState(false)
  const [text, setText] = useState('')
  const current = rows.filter(row => !row.dischargedAt).length
  const discharged = showDischarged && current < rows.length
  const shown = useMemo(() => {
    const query = text.trim().toLocaleLowerCase('tr-TR')
    return rows.filter(row => Boolean(row.dischargedAt) === discharged
      && (!query || [row.patientName, row.wardName, row.bedLabel].some(value => value.toLocaleLowerCase('tr-TR').includes(query))))
  }, [rows, discharged, text])
  const table = useTable(shown, newest, readColumn)
  const title = discharged ? 'Discharged Patients' : 'Current Admissions'
  return <section className="table-card" aria-labelledby="admissions-list">
    <div className="table-toolbar"><h2 id="admissions-list">{title}</h2>
      {/* Sunucu yalnızca açık yatışları döndürür; taburcu listesi yalnızca kayıt varsa sunulur. */}
      {current < rows.length && <div className="segmented" role="group" aria-label="Admission status">
        <button type="button" aria-pressed={!discharged} onClick={() => setDischarged(false)}>Current ({current})</button>
        <button type="button" aria-pressed={discharged} onClick={() => setDischarged(true)}>Discharged ({rows.length - current})</button>
      </div>}
      <label className="search-field"><span className="sr-only">Search admissions</span><Icon name="search" />
        <input className="text-field" type="search" placeholder="Patient, ward or bed" value={text} onChange={event => setText(event.target.value)} /></label>
      {toolbar}
    </div>
    <div className="table-scroll" role="region" aria-labelledby="admissions-list" tabIndex={0}>
      <table className="data-table admission-table"><thead><tr>
        <SortHeader column="patientName" sort={table.sort} onSort={table.setSort}>Patient</SortHeader>
        <SortHeader column="wardName" sort={table.sort} onSort={table.setSort}>Ward</SortHeader>
        <SortHeader column="bedLabel" sort={table.sort} onSort={table.setSort}>Bed</SortHeader>
        <SortHeader column="admittedAt" sort={table.sort} onSort={table.setSort}>Admitted</SortHeader>
        {discharged && <SortHeader column="dischargedAt" sort={table.sort} onSort={table.setSort}>Discharged</SortHeader>}
        {onDischarge && !discharged && <th scope="col">Action</th>}
      </tr></thead><tbody>{table.rows.map(row => <tr key={row.id}>
        <th scope="row">{row.patientName}</th><td>{row.wardName}</td><td>{row.bedLabel}</td>
        <td><time dateTime={row.admittedAt}>{formatDateTime(row.admittedAt)}</time></td>
        {discharged && <td>{row.dischargedAt && <time dateTime={row.dischargedAt}>{formatDateTime(row.dischargedAt)}</time>}</td>}
        {onDischarge && !discharged && <td><Button variant="secondary" className="button--compact" disabled={busy} onClick={() => onDischarge(row)}
          aria-label={'Discharge ' + row.patientName}>Discharge</Button></td>}
      </tr>)}</tbody></table>
      {!shown.length && <p className="table-empty" role="status">{text.trim() ? 'No admissions match this search.'
        : discharged ? 'No patients have been discharged.' : 'No patients are currently admitted.'}</p>}
    </div>
    {shown.length > 10 && <Pagination {...table.pagination} />}
  </section>
}
