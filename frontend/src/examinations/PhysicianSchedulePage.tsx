import { t } from '../i18n/language'
import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import { hospitalDate, isFutureAppointmentDay, slotTime, statusLabel, type AppointmentService, type AppointmentStatus, type ScheduleItem } from '../appointments/model'
import { DailyTimeline } from '../appointments/DailyTimeline'
import { useAuth } from '../auth/AuthProvider'
import { ClinicalNoteEditor } from '../clinicalRecords/ClinicalNoteEditor'
import { ClinicalPanels } from '../clinicalRecords/ClinicalPanels'
import type { ClinicalRecordsService } from '../clinicalRecords/model'
import { useClinicalDrafts } from '../clinicalRecords/usePanelDraft'
import { physicianSchedulePath } from '../auth/routing'
import { DateField } from '../components/DateField'
import { adjacentCalendarDate, formatDateOnly, isDateOnly } from '../components/dateOnly'
import { useFeedback } from '../components/FeedbackProvider'
import { MissingPermission } from '../components/MissingPermission'
import type { RegisterHeaderRefresh } from '../components/refresh'
import { RefreshControl, useRefreshableResource } from '../components/refreshFeedback'
import { useResource } from '../components/useResource'
import { Alert, Button, Card } from '../components/ui'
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

// Kendi programı yalnızca hekimin olur; diğer roller doktoru seçer ve bunun için iki izin daha gerekir.
const selectionPermissions = ['viewAppointments', 'viewDoctors'] as const

export function PhysicianSchedulePage({ services, ...props }: ScheduleProps) {
  const { can } = useAuth()
  const missing = props.selectClinician ? selectionPermissions.filter(permission => !can(permission)) : []
  // İzni olmayan bölümün servisi verilmez; ekran o bölümü çizmez ve isteği göndermez.
  const visible = can('viewClinicalHistory') ? { ...services, laboratory: can('viewLabResults') ? services.laboratory : null }
    : { ...services, clinical: null, encounters: null, examinations: null, laboratory: null }
  const demo = services.mode === 'demo'
  return <WorkflowPage path={physicianSchedulePath} description={props.selectClinician
    ? t('Select a doctor and date to review appointments and clinical records.')
    : t('Review your own appointments and open patient clinical records.')} demo={demo}>
    {missing.length ? <MissingPermission permissions={missing} subject={t('Opening a doctor’s schedule')} /> : services.appointments
      ? <Schedule service={services.appointments} services={visible} {...props} />
      : <Alert>{t('The schedule service is unavailable for this sign-in.')}</Alert>}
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
  const [selected, setSelected] = useState<ScheduleItem | null>(null)
  const action = useAction()
  const { confirm } = useFeedback()
  const { encounters, examinations, clinical, laboratory, demoPdf } = services
  const { can } = useAuth()
  const mayExamine = can('manageExaminations')
  const mayWriteNote = can('editClinicalNote')
  const patientId = selected?.patientId
  const loadHistory = useCallback((signal: AbortSignal) => encounters!.previous(patientId!, signal), [encounters, patientId])
  const history = useRefreshableResource(encounters && patientId ? loadHistory : null, t('Examination history'), demo)
  // Doktor seçilmeden de bölüm ve doktor listeleri yenilenebilir.
  const schedule = useRefreshableResource(canLoad ? load : null, canLoad ? t('Schedule') : t('Department and doctor lists'), demo, 0,
    [departments, doctors, history])
  // Elle yenileme açık hasta kaydını kapatmaz; bölümlerini yeniden okutur.
  const [recordRevision, setRecordRevision] = useState(0)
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
    if (!assignedPhysicianActions || !mayExamine || !current || !row || (!encounters && !examinations)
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
      if (updated.status === 'COMPLETED') return demo ? t('Demo: Examination completed.') : t('Examination completed.')
      return demo ? t('Demo: Examination started.') : t('Examination is in progress.')
    }, error => {
      if (encounters && shouldReconcileEncounter(error)) {
        schedule.retry()
        history.retry()
      }
    })
    if (complete) confirm({ title: t('Complete examination?'), description: t('The saved note will become read-only.'),
      action: t('Complete examination') }, proceed)
    else proceed()
  }

  return <div className="physician-workspace" data-record-open={!!row}>
    <Card className="sprint-stack physician-timeline"><div className="admin-heading-row"><h2 id="daily-schedule">{t('Appointments for {0}', formatDateOnly(date))}</h2>
      <RefreshControl label={t('Refresh schedule')} pending={schedule.loading} refreshing={schedule.refreshing}
        lastSuccess={schedule.lastSuccess} disabled={pending} registerHeader={registerHeader} onRefresh={() => {
          if (!action.pending() && !pendingNoteSave.current) requestLeave(() => {
            if (schedule.refresh()) setRecordRevision(previous => previous + 1)
          })
        }} />
    </div>
      <div className="admin-filters">
        {selectClinician && <>
          <Resource resource={{ ...departments, state: departments.lastSuccess ?? departments.state }} loading={t('Loading departments…')}>{items =>
            <SelectField label={t('Department')} value={department} disabled={pending} onChange={event => {
              const next = event.target.value
              requestLeave(() => { setSelected(null); setClinician(''); setDepartment(next); action.clear() })
            }}><option value="">{t('Select a department')}</option>
              {items.map(item => <option key={item.id} value={item.name}>{item.name}</option>)}
            </SelectField>}
          </Resource>
          <Resource resource={{ ...doctors, state: doctors.lastSuccess ?? doctors.state }} loading={t('Loading doctors…')}>{items =>
            <SelectField label={t('Doctor')} value={clinician} disabled={pending} onChange={event => {
              const next = event.target.value
              requestLeave(() => { setSelected(null); setClinician(next); action.clear() })
            }}><option value="">{t('Select a doctor')}</option>
              {items.map(item => <option key={item.id} value={item.id}>{item.displayName}</option>)}
            </SelectField>}
          </Resource>
        </>}
        <DateField label={t('Schedule date')} value={dateInput} today={today} required disabled={pending}
          error={!isDateOnly(dateInput) ? t('Enter a valid schedule date.') : undefined} onValueChange={changeDate} />
        <div className="admin-actions">
          <Button variant="secondary" disabled={pending || !previousDay} onClick={() => previousDay && changeDate(previousDay)}>{t('Previous day')}</Button>
          <Button variant="secondary" disabled={pending || !nextDay} onClick={() => nextDay && changeDate(nextDay)}>{t('Next day')}</Button>
        </div>
      </div>
      {!canLoad && <p className="muted">{t('Select a department and doctor to view the schedule.')}</p>}
      <Resource resource={schedule.display} loading={t('Loading appointments for {0}…', formatDateOnly(date))}>{rows => rows.length
        ? <ScheduleTable rows={rows} selectedId={selected?.id} busy={pending || schedule.state.status === 'loading'} onSelect={select} />
        : <p role="status">{t('You have no appointments on {0}.', formatDateOnly(date))}</p>}</Resource>
    </Card>
    {row && <section className="sprint-stack physician-record" aria-labelledby="selected-patient-title">
      <Card className="clinical-patient-heading"><div className="admin-heading-row"><h2 id="selected-patient-title">{row.patientName}</h2>
        <Button variant="tertiary" disabled={pending} onClick={() => select(null)}>{t('Close record')}</Button></div>
        <p><time dateTime={row.startsAt}>{slotTime(row)}</time> · <strong>{t(statusLabel[row.status])}</strong></p>
        {!current && <Alert tone="error">{t('This appointment is no longer available in your schedule.')}</Alert>}
        {current && encounters && !waitingForRecovery && !encounterId && (complete || row.status === 'COMPLETED')
          && <Alert tone="error">{t('The examination could not be verified for this appointment. Refresh the history and try again.')}</Alert>}
        {assignedPhysicianActions && complete && noteDirty && !noteSaving && <Alert>{t('Save or discard your note changes before completing the examination.')}</Alert>}
        {assignedPhysicianActions && complete && encounterId && mayWriteNote && !noteDirty && !noteSaving && !savedDiagnosis && <Alert>{t('Save a note with a diagnosis before completing the examination.')}</Alert>}
        {assignedPhysicianActions && futureStart && row.status === 'SCHEDULED' && <Alert>{t('This appointment can be started on its scheduled day or later.')}</Alert>}
        {!assignedPhysicianActions && examinationAction(row.status, false) &&
          <Alert>{t('The server requires the assigned physician to start or complete this examination and save its note.')}</Alert>}
        {!clinical && <MissingPermission permissions={['viewClinicalHistory']} subject={t('Opening the clinical record')} />}
        {clinical && assignedPhysicianActions && examinationAction(row.status, demo) && !(mayExamine && mayWriteNote)
          && <MissingPermission permissions={(['manageExaminations', 'editClinicalNote'] as const).filter(permission => !can(permission))}
            subject={t('Carrying out this examination')} />}
        <div className="admin-actions">
          {current && (encounters || examinations) && (mayExamine || !assignedPhysicianActions) && <ExaminationActionButton status={row.status} demo={demo}
            busy={action.busy} disabled={!assignedPhysicianActions || pending || waitingForRecovery || futureStart
              || (complete && (!savedDiagnosis || noteDirty || noteSaving))} onClick={transition} />}
        </div>
      </Card>
      {clinical && <ClinicalPanels key={row.id + ':' + recordRevision} service={clinical} patientId={row.patientId}
        canEdit={can('editClinicalRecords')} demo={demo} demoPdf={demoPdf} reportDraft={clinicalDraft.report} />}
      {clinical && encounterId && (assignedPhysicianActions && (mayWriteNote || noteDirty) ? <ClinicalNoteEditor key={'clinical-note:' + encounterId + ':' + recordRevision} service={clinical} row={row}
        encounterId={encounterId} onDirtyChange={setNoteDirty} onSavingChange={sendSaving} onSavedDiagnosis={sendSavedDiagnosis} demo={demo}
        transitioning={action.busy} canSave={() => !action.pending()} /> :
        <ReadExaminationNote key={'read-note:' + recordRevision} service={clinical} encounterId={encounterId} patientId={row.patientId} />)}
      {laboratory && encounterId
        ? <ExaminationLaboratory key={'laboratory:' + encounterId + ':' + recordRevision} service={laboratory} encounterId={encounterId}
          patientId={row.patientId} active={complete} demo={demo} />
        : !demo && <UnavailableExaminationLaboratory active={complete} />}
      {clinical && (encounters
        ? <PreviousExaminations history={history} clinical={clinical} patientId={row.patientId} refreshDisabled={pending || noteDirty}
          scheduledVisits={schedule.state.status === 'success' ? schedule.state.data : undefined} laboratory={laboratory} demo={demo} />
        : examinations && <PatientExaminationHistory key={row.patientId + ':' + row.status + ':' + recordRevision} service={examinations}
          clinical={clinical} patientId={row.patientId} laboratory={laboratory} demo={demo} />)}
    </section>}
  </div>
}

function ReadExaminationNote({ service, encounterId, patientId }: {
  service: ClinicalRecordsService; encounterId: string; patientId: string
}) {
  const load = useCallback((signal: AbortSignal) => service.note(encounterId, patientId, signal), [service, encounterId, patientId])
  const note = useResource(load)
  return <Card><h2>{t('Examination note and diagnosis')}</h2>
    <Resource resource={note} loading={t('Loading the examination note…')}>{record => record
      ? <HistoricalNote note={record} /> : <p>{t('No examination note recorded.')}</p>}</Resource>
  </Card>
}
export function ScheduleTable({ rows, selectedId, busy, onSelect }: {
  rows: ScheduleItem[]; selectedId?: string; busy: boolean; onSelect: (row: ScheduleItem) => void
}) {
  return <DailyTimeline rows={rows} labelledBy="daily-schedule" selectedId={selectedId} actions={row =>
    <Button variant="secondary" disabled={busy || selectedId === row.id}
      aria-label={t('Open clinical record for {0}', row.patientName)} onClick={() => onSelect(row)}>
      {selectedId === row.id ? t('Selected') : t('Open record')}
    </Button>} />
}

export function ExaminationActionButton({ status, busy, disabled, demo = true, onClick }: {
  status: AppointmentStatus; busy: boolean; disabled?: boolean; demo?: boolean; onClick: () => void
}) {
  const action = examinationAction(status, demo)
  return action ? <Button disabled={busy || disabled} loading={busy} onClick={onClick}>
    {action === 'start' ? t('Start examination') : t('Complete examination')}
  </Button> : null
}
