import { t } from '../i18n'
import { DayAvailability, ShiftChart, Chart } from '../analytics/Charts'
import { counts } from '../analytics/metrics'
import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import { hospitalDate, isFutureAppointmentDay, slotTime, statusLabel, type AppointmentService, type AppointmentStatus, type ScheduleItem } from '../appointments/model'
import { DailyTimeline } from '../appointments/DailyTimeline'
import { ClinicalNoteEditor } from '../clinicalRecords/ClinicalNoteEditor'
import { ClinicalPanels } from '../clinicalRecords/ClinicalPanels'
import type { ClinicalRecordsService } from '../clinicalRecords/model'
import { useClinicalDrafts } from '../clinicalRecords/usePanelDraft'
import { DateField } from '../components/DateField'
import { adjacentCalendarDate, formatDateOnly, isDateOnly } from '../components/dateOnly'
import { useFeedback } from '../components/FeedbackProvider'
import type { RegisterHeaderRefresh } from '../components/refresh'
import { RefreshControl, useRefreshableResource } from '../components/refreshFeedback'
import { useResource } from '../components/useResource'
import { Alert, Button, Card, EmptyState } from '../components/ui'
import { ExaminationLaboratory, UnavailableExaminationLaboratory } from '../laboratory/LaboratoryPages'
import { useUnsavedPatientForm } from '../patients/useUnsavedPatientForm'
import type { SprintServices } from '../sprintWorkflows/model'
import { Resource, SelectField, useAction, WorkflowPage } from '../sprintWorkflows/ui'
import { examinationAction, recoverEncounter, shouldReconcileEncounter } from './httpEncounterService'
import { HistoricalNote, PatientExaminationHistory, PreviousExaminations } from './PreviousExaminations'

type ScheduleProps = {
  services: SprintServices; onDirtyChange: (dirty: boolean) => void
  onNoteSavingChange: (saving: boolean) => void; requestLeave: (accept: () => void) => void
  registerHeader?: RegisterHeaderRefresh; selectClinician?: boolean
}

const ignoreDraft = () => {}

export function PhysicianSchedulePage(props: ScheduleProps) {
  const demo = props.services.mode === 'demo'
  return <WorkflowPage title={t("Physician schedule")} description={t(props.selectClinician
    ? 'Select a doctor and date to review appointments and clinical records.'
    : 'Review your own appointments and open patient clinical records.')} demo={demo}>
    {props.services.appointments
      ? <Schedule service={props.services.appointments} {...props} />
      : <Alert>{t("The schedule service is unavailable for this sign-in.")}</Alert>}
  </WorkflowPage>
}

function Schedule({ service, services, onDirtyChange, onNoteSavingChange, requestLeave, registerHeader, selectClinician = false }: ScheduleProps & { service: AppointmentService }) {
  const today = hospitalDate()
  const [date, setDate] = useState(today)
  const [dateInput, setDateInput] = useState(today)
  const [department, setDepartment] = useState('')
  const [clinician, setClinician] = useState('')
  const previousDay = adjacentCalendarDate(date, -1)
  const nextDay = adjacentCalendarDate(date, 1)
  const loadDepartments = useCallback((signal: AbortSignal) => service.departments(signal), [service])
  const loadDoctors = useCallback((signal: AbortSignal) => service.clinicians(department, signal), [service, department])
  const departments = useResource(selectClinician ? loadDepartments : null)
  const doctors = useResource(selectClinician && department ? loadDoctors : null)
  const load = useCallback((signal: AbortSignal) => service.schedule({ date, clinicianId: clinician || undefined }, signal),
    [service, date, clinician])
  const demo = services.mode === 'demo'
  const canLoad = !selectClinician || Boolean(clinician)
  const assignedPhysicianActions = !selectClinician || demo
  const schedule = useRefreshableResource(canLoad ? load : null, 'Schedule', demo)
  const [selected, setSelected] = useState<ScheduleItem | null>(null)
  const action = useAction()
  const { confirm } = useFeedback()
  const { encounters, examinations, clinical, laboratory, demoPdf } = services
  const patientId = selected?.patientId
  const loadHistory = useCallback((signal: AbortSignal) => encounters!.previous(patientId!, signal), [encounters, patientId])
  const history = useRefreshableResource(encounters && patientId ? loadHistory : null, 'Examination history', demo)
  const [noteDirty, setNoteDirty] = useState(false)
  const [noteSaving, setNoteSaving] = useState(false)
  const clinicalDraft = useClinicalDrafts()
  const [diagnosedEncounter, setDiagnosedEncounter] = useState<string | null>(null)
  const sendSavedDiagnosis = useCallback((id: string, saved: boolean) => {
    setDiagnosedEncounter(current => saved ? id : current === id ? null : current)
  }, [])
  const pendingNoteSave = useRef(false)
  const sendSaving = useCallback((saving: boolean) => {
    pendingNoteSave.current = saving
    setNoteSaving(saving)
  }, [])
  useLayoutEffect(() => { onDirtyChange(noteDirty || clinicalDraft.dirty) }, [onDirtyChange, noteDirty, clinicalDraft.dirty])
  useLayoutEffect(() => { onNoteSavingChange(noteSaving || clinicalDraft.saving) }, [onNoteSavingChange, noteSaving, clinicalDraft.saving])
  useLayoutEffect(() => () => { onDirtyChange(false); onNoteSavingChange(false) }, [onDirtyChange, onNoteSavingChange])
  useUnsavedPatientForm(clinicalDraft.dirty, ignoreDraft)

  // The unfiltered physician schedule is scoped to the authenticated physician by the server.
  const current = selected && (schedule.state.status === 'success'
    ? schedule.state.data.find(row => row.id === selected.id && row.patientId === selected.patientId && row.clinicianId === selected.clinicianId)
    : selected)
  const recovered = current && history.state.status === 'success' ? recoverEncounter(current, history.state.data) : undefined
  const row = recovered ?? current ?? selected
  const encounterId = demo ? current?.encounterId : recovered?.encounterId
  const waitingForRecovery = !!encounters && history.state.status === 'loading'
  const pending = action.busy || noteSaving || clinicalDraft.saving
  const complete = row?.status === 'IN_EXAMINATION'
  const savedDiagnosis = !!encounterId && diagnosedEncounter === encounterId
  const futureStart = !!row && !complete && isFutureAppointmentDay(row.startsAt, today)

  function changeDate(value: string) {
    if (!isDateOnly(value)) { setDateInput(value); return }
    if (value === date) { setDateInput(date); return }
    setDateInput(date)
    if (pending || action.pending() || pendingNoteSave.current) return
    requestLeave(() => {
      setSelected(null)
      setDate(value)
      setDateInput(value)
      action.clear()
    })
  }

  function select(row: ScheduleItem | null) {
    if (pending || action.pending() || pendingNoteSave.current || row?.id === selected?.id) return
    requestLeave(() => {
      if (row && row.patientId === selected?.patientId) history.retry()
      setSelected(row)
      action.clear()
    })
  }

  function transition() {
    if (!assignedPhysicianActions || !current || !row || (!encounters && !examinations)
      || pending || action.pending() || pendingNoteSave.current || waitingForRecovery) return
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

  return <div className="physician-workspace" data-record-open={!!row}>
    <Card className="sprint-stack physician-timeline"><div className="admin-heading-row"><h2 id="daily-schedule">{t("Appointments for")} {formatDateOnly(date)}</h2>
      <RefreshControl label={t("Refresh schedule")} pending={schedule.state.status === 'loading' || departments.state.status === 'loading' || doctors.state.status === 'loading'} refreshing={schedule.refreshing}
        lastSuccess={schedule.lastSuccess} disabled={pending} registerHeader={registerHeader} onRefresh={() => {
          if (!action.pending() && !pendingNoteSave.current) requestLeave(() => {
            if (selectClinician) {
              departments.retry()
              if (department) doctors.retry()
            }
            if (schedule.refresh()) setSelected(null)
          })
        }} />
    </div>
      <div className="admin-filters">
        {selectClinician && <>
          <Resource resource={departments} loading="Loading departments…">{items =>
            <SelectField label={t("Department")} value={department} disabled={pending} onChange={event => {
              const next = event.target.value
              requestLeave(() => { setSelected(null); setClinician(''); setDepartment(next); action.clear() })
            }}><option value="">{t("Select a department")}</option>
              {items.map(item => <option key={item.id} value={item.name}>{item.name}</option>)}
            </SelectField>}
          </Resource>
          <Resource resource={doctors} loading="Loading doctors…">{items =>
            <SelectField label={t("Doctor")} value={clinician} disabled={pending} onChange={event => {
              const next = event.target.value
              requestLeave(() => { setSelected(null); setClinician(next); action.clear() })
            }}><option value="">{t("Select a doctor")}</option>
              {items.map(item => <option key={item.id} value={item.id}>{item.displayName}</option>)}
            </SelectField>}
          </Resource>
        </>}
        <DateField label={t("Schedule date")} value={dateInput} today={today} required disabled={pending}
          error={t(!isDateOnly(dateInput) ? 'Enter a valid schedule date.' : undefined)} onValueChange={changeDate} />
        <div className="admin-actions">
          <Button variant="secondary" disabled={pending || !previousDay} onClick={() => previousDay && changeDate(previousDay)}>{t("Previous day")}</Button>
          <Button variant="secondary" disabled={pending || !nextDay} onClick={() => nextDay && changeDate(nextDay)}>{t("Next day")}</Button>
        </div>
      </div>
      <div className="insights schedule-insights">
      {!demo && selectClinician && clinician && <DayAvailability services={services} doctor={clinician} day={date} version={departments.attempt}/>}
      {!demo && selectClinician && <ShiftChart sprint={services} day={date} doctor={clinician} version={departments.attempt}/>}
      {schedule.state.status==='success' && schedule.state.data.length>0 && <Chart title={t("Appointment status")} kind="stack"
        items={counts(schedule.state.data.map(item=>statusLabel[item.status]))}/>}
      </div>
      {!canLoad && <EmptyState icon="staff" title="Select a department and doctor to view the schedule." />}
      <Resource resource={schedule.display} loading={`Loading appointments for ${formatDateOnly(date)}…`}>{rows => rows.length
        ? <ScheduleTable rows={rows} selectedId={selected?.id} busy={pending || schedule.state.status === 'loading'} onSelect={select} />
        : <p role="status">{selectClinician ? t("No appointments match this doctor and date.") : <>{t("You have no appointments on")} {formatDateOnly(date)}.</>}</p>}</Resource>
    </Card>
    {row && <section className="sprint-stack physician-record" aria-labelledby="selected-patient-title">
      <Card className="clinical-patient-heading"><div className="admin-heading-row"><h2 id="selected-patient-title">{row.patientName}</h2>
        <Button variant="tertiary" disabled={pending} onClick={() => select(null)}>{t("Close record")}</Button></div>
        <p><time dateTime={row.startsAt}>{slotTime(row)}</time> · <strong>{t(statusLabel[row.status])}</strong></p>
        {!current && <Alert tone="error">{t("This appointment is no longer available in your schedule.")}</Alert>}
        {current && encounters && !waitingForRecovery && !encounterId && (complete || row.status === 'COMPLETED')
          && <Alert tone="error">{t("The examination could not be verified for this appointment. Refresh the history and try again.")}</Alert>}
        {assignedPhysicianActions && complete && noteDirty && !noteSaving && <Alert>{t("Save or discard your note changes before completing the examination.")}</Alert>}
        {assignedPhysicianActions && complete && encounterId && !noteDirty && !noteSaving && !savedDiagnosis && <Alert>{t("Save a note with a diagnosis before completing the examination.")}</Alert>}
        {assignedPhysicianActions && futureStart && row.status === 'SCHEDULED' && <Alert>{t("This appointment can be started on its scheduled day or later.")}</Alert>}
        {!assignedPhysicianActions && examinationAction(row.status, false) &&
          <Alert>{t("The server requires the assigned physician to start or complete this examination and save its note.")}</Alert>}
        <div className="admin-actions">
          {current && (encounters || examinations) && <ExaminationActionButton status={row.status} demo={demo}
            busy={action.busy} disabled={!assignedPhysicianActions || pending || waitingForRecovery || futureStart
              || (complete && (!savedDiagnosis || noteDirty || noteSaving))} onClick={transition} />}
        </div>
      </Card>
      {clinical && <ClinicalPanels key={row.id} service={clinical} patientId={row.patientId} demo={demo}
        demoPdf={demoPdf} reportDraft={clinicalDraft.report} />}
      {clinical && encounterId && (assignedPhysicianActions ? <ClinicalNoteEditor key={'clinical-note:' + encounterId} service={clinical} row={row}
        encounterId={encounterId} onDirtyChange={setNoteDirty} onSavingChange={sendSaving} onSavedDiagnosis={sendSavedDiagnosis} demo={demo}
        transitioning={action.busy} canSave={() => !action.pending()} /> :
        <ReadExaminationNote service={clinical} encounterId={encounterId} patientId={row.patientId} />)}
      {laboratory && encounterId
        ? <ExaminationLaboratory key={'laboratory:' + encounterId} service={laboratory} encounterId={encounterId}
          patientId={row.patientId} active={complete} demo={demo} />
        : !demo && <UnavailableExaminationLaboratory />}
      {clinical && (encounters
        ? <PreviousExaminations history={history} clinical={clinical} patientId={row.patientId} refreshDisabled={pending || noteDirty}
          scheduledVisits={schedule.state.status === 'success' ? schedule.state.data : undefined} laboratory={laboratory} demo={demo} />
        : examinations && <PatientExaminationHistory key={row.patientId + ':' + row.status} service={examinations}
          clinical={clinical} patientId={row.patientId} laboratory={laboratory} demo={demo} />)}
    </section>}
  </div>
}

function ReadExaminationNote({ service, encounterId, patientId }: {
  service: ClinicalRecordsService; encounterId: string; patientId: string
}) {
  const load = useCallback((signal: AbortSignal) => service.note(encounterId, patientId, signal), [service, encounterId, patientId])
  const note = useResource(load)
  return <Card><h2>{t("Examination note and diagnosis")}</h2>
    <Resource resource={note} loading="Loading the examination note…">{record => record
      ? <HistoricalNote note={record} /> : <p>{t("No examination note recorded.")}</p>}</Resource>
  </Card>
}
export function ScheduleTable({ rows, selectedId, busy, onSelect }: {
  rows: ScheduleItem[]; selectedId?: string; busy: boolean; onSelect: (row: ScheduleItem) => void
}) {
  return <DailyTimeline rows={rows} labelledBy="daily-schedule" selectedId={selectedId} actions={row =>
    <Button variant="secondary" disabled={busy || selectedId === row.id}
      aria-label={t('Open clinical record for ' + row.patientName)} onClick={() => onSelect(row)}>
      {t(selectedId === row.id ? 'Selected' : 'Open record')}
    </Button>} />
}

export function ExaminationActionButton({ status, busy, disabled, demo = true, onClick }: {
  status: AppointmentStatus; busy: boolean; disabled?: boolean; demo?: boolean; onClick: () => void
}) {
  const action = examinationAction(status, demo)
  return action ? <Button disabled={busy || disabled} loading={busy} onClick={onClick}>
    {t(action === 'start' ? 'Start examination' : 'Complete examination')}
  </Button> : null
}
