import { useCallback, useRef, useState } from 'react'
import { hospitalDate, isFutureAppointmentDay, slotTime, statusLabel, type AppointmentService, type AppointmentStatus, type ScheduleItem } from '../appointments/model'
import { ClinicalNoteEditor } from '../clinicalRecords/ClinicalNoteEditor'
import { MedicalHistoryPanel } from '../clinicalRecords/MedicalHistoryPanel'
import { MedicationPanel } from '../clinicalRecords/MedicationPanel'
import { ReportPanel } from '../clinicalRecords/ReportPanel'
import type { ClinicalRecordsService } from '../clinicalRecords/model'
import { DateField } from '../components/DateField'
import { adjacentCalendarDate, formatDateOnly, isDateOnly } from '../components/dateOnly'
import { useFeedback } from '../components/FeedbackProvider'
import type { RegisterHeaderRefresh } from '../components/refresh'
import { RefreshControl, useRefreshableResource } from '../components/refreshFeedback'
import { Alert, Button, Card } from '../components/ui'
import { ExaminationLaboratory } from '../laboratory/LaboratoryPages'
import type { SprintServices } from '../sprintWorkflows/model'
import { Resource, useAction, WorkflowPage } from '../sprintWorkflows/ui'
import { examinationAction, recoverEncounter, shouldReconcileEncounter } from './httpEncounterService'
import { PatientExaminationHistory, PreviousExaminations } from './PreviousExaminations'

type ScheduleProps = {
  services: SprintServices; onDirtyChange: (dirty: boolean) => void
  onNoteSavingChange: (saving: boolean) => void; requestLeave: (accept: () => void) => void
  registerHeader?: RegisterHeaderRefresh
}

export function PhysicianSchedulePage(props: ScheduleProps) {
  const demo = props.services.mode === 'demo'
  return <WorkflowPage title="Physician schedule" description="Review your own appointments and open patient clinical records." demo={demo}>
    {props.services.appointments
      ? <Schedule service={props.services.appointments} {...props} />
      : <Alert>The schedule is unavailable with this development sign-in. Enable the sprint demo to use synthetic records.</Alert>}
  </WorkflowPage>
}

function Schedule({ service, services, onDirtyChange, onNoteSavingChange, requestLeave, registerHeader }: ScheduleProps & { service: AppointmentService }) {
  const today = hospitalDate()
  const [date, setDate] = useState(today)
  const [dateInput, setDateInput] = useState(today)
  const previousDay = adjacentCalendarDate(date, -1)
  const nextDay = adjacentCalendarDate(date, 1)
  const load = useCallback((signal: AbortSignal) => service.schedule({ date }, signal), [service, date])
  const demo = services.mode === 'demo'
  const schedule = useRefreshableResource(load, 'Schedule', demo)
  const [selected, setSelected] = useState<ScheduleItem | null>(null)
  const action = useAction()
  const { confirm } = useFeedback()
  const { encounters, examinations, clinical, laboratory, demoPdf } = services
  const patientId = selected?.patientId
  const loadHistory = useCallback((signal: AbortSignal) => encounters!.previous(patientId!, signal), [encounters, patientId])
  const history = useRefreshableResource(encounters && patientId ? loadHistory : null, 'Examination history', demo)
  const [noteDirty, setNoteDirty] = useState(false)
  const [noteSaving, setNoteSaving] = useState(false)
  const [diagnosedEncounter, setDiagnosedEncounter] = useState<string | null>(null)
  const sendSavedDiagnosis = useCallback((id: string, saved: boolean) => {
    setDiagnosedEncounter(current => saved ? id : current === id ? null : current)
  }, [])
  const pendingNoteSave = useRef(false)
  const sendDirty = useCallback((dirty: boolean) => {
    setNoteDirty(dirty)
    onDirtyChange(dirty)
  }, [onDirtyChange])
  const sendSaving = useCallback((saving: boolean) => {
    pendingNoteSave.current = saving
    setNoteSaving(saving)
    onNoteSavingChange(saving)
  }, [onNoteSavingChange])

  // The unfiltered physician schedule is scoped to the authenticated physician by the server.
  const current = selected && (schedule.state.status === 'success'
    ? schedule.state.data.find(row => row.id === selected.id && row.patientId === selected.patientId && row.clinicianId === selected.clinicianId)
    : selected)
  const recovered = current && history.state.status === 'success' ? recoverEncounter(current, history.state.data) : undefined
  const row = recovered ?? current ?? selected
  const encounterId = demo ? current?.encounterId : recovered?.encounterId
  const waitingForRecovery = !!encounters && history.state.status === 'loading'
  const pending = action.busy || noteSaving
  const complete = row?.status === 'IN_EXAMINATION'
  const savedDiagnosis = !!encounterId && diagnosedEncounter === encounterId
  const futureStart = !!row && !complete && isFutureAppointmentDay(row.startsAt, today)

  function changeDate(value: string) {
    if (!isDateOnly(value)) { setDateInput(value); return }
    if (value === date) { setDateInput(date); return }
    setDateInput(date)
    if (action.pending() || pendingNoteSave.current) return
    requestLeave(() => {
      setSelected(null)
      setDate(value)
      setDateInput(value)
      action.clear()
    })
  }

  function select(row: ScheduleItem | null) {
    if (action.pending() || pendingNoteSave.current || row?.id === selected?.id) return
    requestLeave(() => {
      if (row && row.patientId === selected?.patientId) history.retry()
      setSelected(row)
      action.clear()
    })
  }

  function transition() {
    if (!current || !row || (!encounters && !examinations) || action.pending() || pendingNoteSave.current || waitingForRecovery) return
    const nextAction = examinationAction(row.status, demo)
    if (!nextAction || (nextAction === 'start' && isFutureAppointmentDay(row.startsAt))
      || (complete && (!savedDiagnosis || noteDirty))) return
    const proceed = () => void action.run(signal => {
      if (encounters) return complete ? encounters.complete(row, signal) : encounters.start(row, signal)
      return complete ? examinations!.complete(row.id) : examinations!.start(row.id)
    }, updated => {
      setSelected(updated)
      schedule.retry()
      history.retry()
      if (updated.status === 'COMPLETED') return demo ? 'Demo: Examination completed.' : 'Examination completed.'
      return demo ? 'Demo: Examination started.' : 'Examination is in progress.'
    }, error => {
      if (encounters && shouldReconcileEncounter(error)) {
        schedule.retry()
        history.retry()
      }
    })
    if (complete) confirm({ title: 'Complete examination?', description: 'The saved note will become read-only.',
      action: 'Complete examination' }, proceed)
    else proceed()
  }

  return <>
    <Card className="sprint-stack"><div className="admin-heading-row"><h2 id="daily-schedule">Appointments for {formatDateOnly(date)}</h2>
      <RefreshControl label="Refresh schedule" pending={schedule.state.status === 'loading'} refreshing={schedule.refreshing}
        lastSuccess={schedule.lastSuccess} disabled={pending} registerHeader={registerHeader} onRefresh={() => {
          if (!action.pending() && !pendingNoteSave.current) requestLeave(() => {
            if (schedule.refresh()) setSelected(null)
          })
        }} />
    </div>
      <div className="admin-filters">
        <DateField label="Schedule date" value={dateInput} today={today} required disabled={pending}
          error={!isDateOnly(dateInput) ? 'Enter a valid schedule date.' : undefined} onValueChange={changeDate} />
        <div className="admin-actions">
          <Button variant="secondary" disabled={pending || !previousDay} onClick={() => previousDay && changeDate(previousDay)}>Previous day</Button>
          <Button variant="secondary" disabled={pending || !nextDay} onClick={() => nextDay && changeDate(nextDay)}>Next day</Button>
        </div>
      </div>
      <Resource resource={schedule.display} loading={`Loading appointments for ${formatDateOnly(date)}…`}>{rows => rows.length
        ? <ScheduleTable rows={rows} selectedId={selected?.id} busy={pending || schedule.state.status === 'loading'} onSelect={select} />
        : <p role="status">You have no appointments on {formatDateOnly(date)}.</p>}</Resource>
    </Card>
    {row && <>
      <Card><div className="admin-heading-row"><h2>{row.patientName}</h2>
        <Button variant="tertiary" disabled={pending} onClick={() => select(null)}>Close record</Button></div>
        <p><time dateTime={row.startsAt}>{slotTime(row)}</time> · <strong>{statusLabel[row.status]}</strong></p>
        {!current && <Alert tone="error">This appointment is no longer available in your schedule.</Alert>}
        {current && encounters && !waitingForRecovery && !encounterId && (complete || row.status === 'COMPLETED')
          && <Alert tone="error">The examination could not be verified for this appointment. Refresh the history and try again.</Alert>}
        {complete && noteDirty && !noteSaving && <Alert>Save or discard your note changes before completing the examination.</Alert>}
        {complete && encounterId && !noteDirty && !noteSaving && !savedDiagnosis && <Alert>Save a note with a diagnosis before completing the examination.</Alert>}
        {futureStart && row.status === 'SCHEDULED' && <Alert>This appointment can be started on its scheduled day or later.</Alert>}
        <div className="admin-actions">
          {current && (encounters || examinations) && <ExaminationActionButton status={row.status} demo={demo}
            busy={action.busy} disabled={waitingForRecovery || futureStart || (complete && (!savedDiagnosis || noteDirty || noteSaving))} onClick={transition} />}
        </div>
      </Card>
      {clinical && <ClinicalPanels key={row.id} service={clinical} row={row} demo={demo} demoPdf={demoPdf} />}
      {clinical && encounterId && <ClinicalNoteEditor key={'clinical-note:' + encounterId} service={clinical} row={row}
        encounterId={encounterId} onDirtyChange={sendDirty} onSavingChange={sendSaving} onSavedDiagnosis={sendSavedDiagnosis} demo={demo}
        transitioning={action.busy} canSave={() => !action.pending()} />}
      {laboratory && encounterId
        ? <ExaminationLaboratory key={'laboratory:' + encounterId} service={laboratory} encounterId={encounterId}
          patientId={row.patientId} active={complete} demo={demo} />
        : !demo && <Alert>Laboratory test requests and results are unavailable in this release.</Alert>}
      {clinical && (encounters
        ? <PreviousExaminations history={history} clinical={clinical} patientId={row.patientId} refreshDisabled={pending || noteDirty}
          scheduledVisits={schedule.state.status === 'success' ? schedule.state.data : undefined} laboratory={laboratory} demo={demo} />
        : examinations && <PatientExaminationHistory key={row.patientId + ':' + row.status} service={examinations}
          clinical={clinical} patientId={row.patientId} laboratory={laboratory} demo={demo} />)}
    </>}
  </>
}
export function ScheduleTable({ rows, selectedId, busy, onSelect }: {
  rows: ScheduleItem[]; selectedId?: string; busy: boolean; onSelect: (row: ScheduleItem) => void
}) {
  return <div className="table-scroll" role="region" aria-labelledby="daily-schedule" tabIndex={0}>
    <table className="data-table physician-schedule-table"><thead><tr><th scope="col">Patient</th><th scope="col">Hospital time</th>
      <th scope="col">Status</th><th scope="col">Action</th></tr></thead>
      <tbody>{rows.map(row => <tr key={row.id} className={row.status === 'CANCELLED' ? 'physician-schedule-cancelled' : undefined}>
        <th scope="row">{row.patientName}</th>
        <td><time dateTime={row.startsAt}>{slotTime(row)}</time></td>
        <td className="nowrap">{row.status === 'CANCELLED' ? <span className="status-chip">{statusLabel[row.status]}</span> : statusLabel[row.status]}</td>
        <td><Button variant="secondary" disabled={busy || selectedId === row.id}
          aria-label={'Open clinical record for ' + row.patientName} onClick={() => onSelect(row)}>Open record</Button></td>
      </tr>)}</tbody></table>
  </div>
}

export function ExaminationActionButton({ status, busy, disabled, demo = true, onClick }: {
  status: AppointmentStatus; busy: boolean; disabled?: boolean; demo?: boolean; onClick: () => void
}) {
  const action = examinationAction(status, demo)
  return action ? <Button disabled={busy || disabled} loading={busy} onClick={onClick}>
    {action === 'start' ? 'Start examination' : 'Complete examination'}
  </Button> : null
}

function ClinicalPanels({ service, row, demo, demoPdf }: {
  service: ClinicalRecordsService; row: ScheduleItem; demo: boolean; demoPdf?: () => File
}) {
  const [medications, setMedications] = useState(false)
  const [reports, setReports] = useState(false)
  return <>
    <MedicalHistoryPanel service={service} patientId={row.patientId} demo={demo} />
    <div className="admin-actions">
      <Button variant="secondary" aria-expanded={medications} onClick={() => setMedications(!medications)}>{medications ? 'Hide medications' : 'Show medications'}</Button>
      <Button variant="secondary" aria-expanded={reports} onClick={() => setReports(!reports)}>{reports ? 'Hide medical reports' : 'Show medical reports'}</Button>
    </div>
    {medications && <MedicationPanel service={service} patientId={row.patientId} demo={demo} />}
    {reports && <ReportPanel service={service} patientId={row.patientId} demo={demo} demoPdf={demoPdf} />}
  </>
}
