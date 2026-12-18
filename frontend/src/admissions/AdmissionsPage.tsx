import { useCallback, useState } from 'react'
import { PatientPicker } from '../appointments/AppointmentsPage'
import type { PatientChoice } from '../appointments/model'
import { useFeedback } from '../components/FeedbackProvider'
import type { RegisterHeaderRefresh } from '../components/refresh'
import { RefreshControl, useRefreshableResource } from '../components/refreshFeedback'
import { useResource } from '../components/useResource'
import { Alert, Button, Card } from '../components/ui'
import { WorkflowError } from '../sprintWorkflows/http'
import { Resource, SelectField, useAction, WorkflowPage } from '../sprintWorkflows/ui'
import type { Admission, AdmissionsService } from './model'

const hospitalTime = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Istanbul', dateStyle: 'short', timeStyle: 'short' })

export function AdmissionsPage({ service, demo, canManage, registerHeader }: {
  service: AdmissionsService | null; demo: boolean; canManage: boolean; registerHeader?: RegisterHeaderRefresh
}) {
  return <WorkflowPage title="Admissions" description="Review inpatient admissions and bed assignments." demo={demo}>
    {service ? <AdmissionsWorkflow service={service} canManage={canManage} demo={demo} registerHeader={registerHeader} />
      : <Alert>Inpatient admissions and discharge are unavailable in this release.</Alert>}
  </WorkflowPage>
}

function AdmissionsWorkflow({ service, canManage, demo, registerHeader }: {
  service: AdmissionsService; canManage: boolean; demo: boolean; registerHeader?: RegisterHeaderRefresh
}) {
  const [patient, setPatient] = useState<PatientChoice | null>(null)
  const [bedId, setBedId] = useState('')
  const [revision, setRevision] = useState(0)
  const action = useAction()
  const { confirm } = useFeedback()
  const loadAdmissions = useCallback((signal: AbortSignal) => service.list(signal), [service])
  const loadBeds = useCallback((signal: AbortSignal) => service.availableBeds(signal), [service])
  const admissions = useRefreshableResource(loadAdmissions, 'Admissions', demo, revision)
  const beds = useResource(canManage ? loadBeds : null, revision)
  const prefix = demo ? 'Demo: ' : ''
  const refresh = () => setRevision(previous => previous + 1)

  function reconcile(error: unknown) {
    if (error instanceof WorkflowError && ['BED_NOT_AVAILABLE', 'ADMISSION_STATE_CONFLICT'].includes(error.code)) {
      setBedId('')
      refresh()
    }
  }

  function discharge(row: Admission) {
    if (action.pending()) return
    confirm({ title: 'Discharge patient?', description: 'Discharge ' + row.patientName + ' and release bed ' + row.bedLabel + '.',
      action: 'Discharge patient', danger: true }, () => void action.run(signal => service.discharge(row.id, signal), saved => {
      refresh()
      return prefix + 'Patient discharged' + (saved.dischargedAt ? ' at ' + hospitalTime.format(new Date(saved.dischargedAt)) : '') + '.'
    }, reconcile))
  }

  return <>
    {canManage && <Card className="sprint-stack"><h2>Admit a patient</h2>
      <PatientPicker service={service} selected={patient} onSelect={setPatient} disabled={action.busy} />
      <Resource resource={beds} loading="Checking available beds…">{choices => choices.length ? <form className="admin-filters" onSubmit={event => {
        event.preventDefault()
        if (!patient || !choices.some(bed => bed.id === bedId)) return
        void action.run(signal => service.admit(patient.id, bedId, signal), saved => {
          setBedId(''); setPatient(null); refresh()
          return prefix + 'Patient admitted to ' + saved.wardName + ' · ' + saved.bedLabel + '.'
        }, reconcile)
      }}>
        <SelectField label="Available bed" value={bedId} disabled={action.busy} onChange={event => setBedId(event.target.value)}>
          <option value="">Select a bed</option>
          {choices.map(bed => <option key={bed.id} value={bed.id}>{bed.name}</option>)}
        </SelectField>
        <div className="admin-actions">
          <Button type="submit" disabled={!patient || !bedId || action.busy} loading={action.busy}>Admit patient</Button>
        </div>
      </form> : <p role="status">No beds are available in active wards.</p>}</Resource>
    </Card>}
    <Card className="sprint-stack">
      <div className="admin-heading-row"><h2 id="admissions-list">Current admissions</h2>
        <RefreshControl label="Refresh admissions" pending={admissions.state.status === 'loading' || beds.state.status === 'loading'}
          refreshing={admissions.refreshing} lastSuccess={admissions.lastSuccess} disabled={action.busy} registerHeader={registerHeader}
          onRefresh={() => { if (admissions.refresh() && canManage) beds.retry() }} />
      </div>
      <Resource resource={admissions.display} loading="Loading admissions…">{rows => <>
        <AdmissionTable rows={rows.filter(row => !row.dischargedAt)} heading="admissions-list" busy={action.busy || admissions.state.status === 'loading'}
          onDischarge={canManage ? discharge : undefined} />
        {rows.some(row => row.dischargedAt) && <>
          <h2 id="discharged-patients">Discharged patients</h2>
          <AdmissionTable rows={rows.filter(row => row.dischargedAt)} heading="discharged-patients" />
        </>}
      </>}</Resource>
    </Card>
  </>
}

function AdmissionTable({ rows, heading, onDischarge, busy }: {
  rows: Admission[]; heading: string; onDischarge?: (row: Admission) => void; busy?: boolean
}) {
  if (!rows.length) return <p role="status">No patients are currently admitted.</p>
  return <div className="table-scroll" role="region" aria-labelledby={heading} tabIndex={0}>
    <table className="data-table admission-table"><thead><tr>
      <th scope="col">Patient</th><th scope="col">Ward and bed</th><th scope="col">Admitted</th><th scope="col">Discharged</th>
      {onDischarge && <th scope="col">Action</th>}
    </tr></thead><tbody>{rows.map(row => <tr key={row.id}>
      <th scope="row">{row.patientName}</th><td>{row.wardName} · {row.bedLabel}</td>
      <td><time dateTime={row.admittedAt}>{hospitalTime.format(new Date(row.admittedAt))}</time></td>
      <td>{row.dischargedAt ? <time dateTime={row.dischargedAt}>{hospitalTime.format(new Date(row.dischargedAt))}</time> : '—'}</td>
      {onDischarge && <td><Button variant="secondary" disabled={busy} onClick={() => onDischarge(row)}
        aria-label={'Discharge ' + row.patientName}>Discharge</Button></td>}
    </tr>)}</tbody></table>
  </div>
}
