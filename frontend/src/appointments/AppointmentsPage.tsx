import { useCallback, useId, useState, type FormEvent } from 'react'
import { DateField } from '../components/DateField'
import { useFeedback } from '../components/FeedbackProvider'
import { MissingPermission } from '../components/MissingPermission'
import { useReportRefresh, type RefreshReport } from '../components/refreshFeedback'
import { isDateOnly } from '../components/dateOnly'
import { useResource } from '../components/useResource'
import { Alert, Button, Card, TextField } from '../components/ui'
import { validatePatientQuery, type PatientQuery, type SearchMode } from '../patients/search/model'
import type { ExaminationService } from '../sprintWorkflows/model'
import { WorkflowError } from '../sprintWorkflows/http'
import { Resource, SelectField, useAction, WorkflowPage } from '../sprintWorkflows/ui'
import { DailyTimeline } from './DailyTimeline'
import { chronological, formatHospitalDate, hospitalDate, slotTime, type AppointmentService, type AppointmentStatus, type PatientChoice, type ScheduleItem, type Slot } from './model'

export function PatientPicker({ service, disabled, selected, onSelect }: {
  service: Pick<AppointmentService, 'patients'>; disabled: boolean; selected: PatientChoice | null; onSelect: (patient: PatientChoice | null) => void
}) {
  const [mode, setMode] = useState<SearchMode>('name')
  const [text, setText] = useState('')
  const [error, setError] = useState('')
  const [query, setQuery] = useState<PatientQuery | null>(null)
  const load = useCallback((signal: AbortSignal) => service.patients(query!, signal), [service, query])
  const patients = useResource(query ? load : null)

  function clearSelection() { setQuery(null); setError(''); onSelect(null) }

  function submit(event: FormEvent) {
    event.preventDefault()
    if (disabled) return
    const result = validatePatientQuery(mode, text)
    if ('error' in result) { setError(result.error); return }
    setError('')
    onSelect(null)
    setQuery(result.query)
  }

  return <>
    <form className="admin-filters" onSubmit={submit} noValidate>
      <SelectField label="Search by" value={mode} disabled={disabled} onChange={event => {
        setMode(event.target.value as SearchMode); setText(''); clearSelection()
      }}><option value="name">Patient name</option><option value="nationalId">National ID</option></SelectField>
      <TextField label={mode === 'name' ? 'Patient name' : 'National ID'} type="search" error={error} value={text} disabled={disabled}
        inputMode={mode === 'nationalId' ? 'numeric' : undefined} onChange={event => { setText(event.target.value); clearSelection() }} />
      <div className="admin-actions"><Button type="submit" disabled={disabled}>Search patients</Button></div>
    </form>
    <Resource resource={patients} loading="Searching patients…">{rows => rows.length
      ? <SelectField label="Existing patient" value={selected?.id ?? ''} disabled={disabled} onChange={event => onSelect(rows.find(row => row.id === event.target.value) ?? null)}>
        <option value="">Select a patient</option>{rows.map(row => <option key={row.id} value={row.id}>
          {row.details ? row.name + ' · ' + row.details : row.name}
        </option>)}
      </SelectField>
      : <p role="status">No patients match this search.</p>}</Resource>
  </>
}

function useAvailableSlots(service: AppointmentService, clinicianId: string, date: string, revision: number) {
  const load = useCallback((signal: AbortSignal) => service.available(clinicianId, date, signal), [service, clinicianId, date])
  return useResource(clinicianId && isDateOnly(date) && date >= hospitalDate() ? load : null, revision)
}

function SlotPicker({ slots, selected, disabled, onChange }: {
  slots: ReturnType<typeof useAvailableSlots>; selected: Slot | null; disabled: boolean; onChange: (slot: Slot) => void
}) {
  const group = useId()
  return <div className="slot-picker"><Resource resource={slots} loading="Checking available time slots…">{rows => rows.length
    ? <fieldset className="slot-timeline" disabled={disabled}>
      <legend>Available 15-minute slots (hospital time)</legend>
      <div className="slot-blocks">{[...rows].sort(chronological).map(slot => <label key={slot.startsAt}>
        <input type="radio" name={group} checked={slot.startsAt === selected?.startsAt} onChange={() => onChange(slot)} />
        <time dateTime={slot.startsAt}>{slotTime(slot)}</time>
      </label>)}</div>
    </fieldset>
    : <p role="status">No available slots for this date.</p>}</Resource></div>
}

// Her işlem ayrı bir izindir. İzni olmayan işlem ve bölüm ekranda yer almaz.
export interface AppointmentAccess {
  view: boolean; book: boolean; cancel: boolean; reschedule: boolean; checkIn: boolean; findPatients: boolean
}

export function describeAppointmentAccess({ book, cancel, reschedule, checkIn }: AppointmentAccess) {
  const actions = [book && 'book', cancel && 'cancel', reschedule && 'reschedule', checkIn && 'check in'].filter(Boolean) as string[]
  const last = actions.pop()
  if (!last) return 'Review the appointments of a doctor.'
  const text = actions.length ? actions.join(', ') + ' or ' + last : last
  return text[0].toUpperCase() + text.slice(1) + (checkIn ? ' a patient.' : ' appointments.')
}

export function AppointmentsPage({ service, examinations, demo, access, refreshVersion = 0, reportRefresh }: {
  service: AppointmentService | null; examinations: ExaminationService | null; demo: boolean; access: AppointmentAccess
  refreshVersion?: number; reportRefresh?: RefreshReport
}) {
  return <WorkflowPage title="Appointments" description={describeAppointmentAccess(access)} demo={demo}>
    {service ? <AppointmentWorkflow service={service} examinations={access.checkIn ? examinations : null} demo={demo} access={access}
      refreshVersion={refreshVersion} reportRefresh={reportRefresh} />
      : <Alert>The appointment service is unavailable for this sign-in.</Alert>}
  </WorkflowPage>
}

export function AppointmentRowActions({ status, busy, onCancel, onReschedule, onCheckIn, checkInUnavailable }: {
  status: AppointmentStatus; busy: boolean; onCancel?: () => void; onReschedule?: () => void; onCheckIn?: () => void
  checkInUnavailable?: boolean
}) {
  const available = onCancel || onReschedule || onCheckIn || checkInUnavailable
  return <div className="admin-actions">{status === 'SCHEDULED' && available ? <>
    {onCancel && <Button variant="danger" disabled={busy} onClick={onCancel}>Cancel</Button>}
    {onReschedule && <Button variant="secondary" disabled={busy} onClick={onReschedule}>Reschedule</Button>}
    {onCheckIn && <Button variant="secondary" disabled={busy} onClick={onCheckIn}>Check in</Button>}
    {checkInUnavailable && <Button variant="secondary" disabled>Check in</Button>}
  </> : <span className="muted">—</span>}</div>
}

function AppointmentWorkflow({ service, examinations, demo, access, refreshVersion, reportRefresh }: {
  service: AppointmentService; examinations: ExaminationService | null; demo: boolean; access: AppointmentAccess
  refreshVersion: number; reportRefresh?: RefreshReport
}) {
  const today = hospitalDate()
  const [department, setDepartment] = useState('')
  const [clinician, setClinician] = useState('')
  const [date, setDate] = useState(today)
  const [patient, setPatient] = useState<PatientChoice | null>(null)
  const [slot, setSlot] = useState<Slot | null>(null)
  const [move, setMove] = useState<ScheduleItem | null>(null)
  const [targetDate, setTargetDate] = useState(today)
  const [targetSlot, setTargetSlot] = useState<Slot | null>(null)
  const [revision, setRevision] = useState(0)
  const action = useAction()
  const { confirm } = useFeedback()
  const loadDepartments = useCallback((signal: AbortSignal) => service.departments(signal), [service])
  const departments = useResource(loadDepartments, refreshVersion)
  const loadDoctors = useCallback((signal: AbortSignal) => service.clinicians(department, signal), [service, department])
  const doctors = useResource(department ? loadDoctors : null, refreshVersion)
  const loadSchedule = useCallback((signal: AbortSignal) => service.schedule({ clinicianId: clinician, date }, signal), [service, clinician, date])
  const version = revision + refreshVersion
  const schedule = useResource(access.view && clinician && isDateOnly(date) ? loadSchedule : null, version)
  const slots = useAvailableSlots(service, access.book && access.findPatients ? clinician : '', date, version)
  const moveSlots = useAvailableSlots(service, move?.clinicianId ?? '', targetDate, version)
  const bookable = slots.state.status === 'success' ? slots.state.data.find(item => item.startsAt === slot?.startsAt) : undefined
  const reschedulable = moveSlots.state.status === 'success'
    ? moveSlots.state.data.find(item => item.startsAt === targetSlot?.startsAt) : undefined
  const states = [departments, doctors, schedule, slots, moveSlots].map(resource => resource.state.status)
  useReportRefresh(reportRefresh, refreshVersion, action.busy || states.includes('loading') ? 'loading' : states.includes('error') ? 'error' : 'success', demo)
  const prefix = demo ? 'Demo: ' : ''

  function refresh() {
    setSlot(null)
    setTargetSlot(null)
    setRevision(value => value + 1)
  }

  function refreshOnConflict(error: unknown) {
    if (error instanceof WorkflowError && ['409', 'CONFLICT', 'SLOT_UNAVAILABLE', 'APPOINTMENT_STATE_CONFLICT', 'PATIENT_ALREADY_BOOKED'].includes(error.code)) refresh()
  }

  function resetSelection() {
    setMove(null); setSlot(null); setTargetSlot(null); action.clear()
  }

  function book(event: FormEvent) {
    event.preventDefault()
    if (!patient || !bookable || !clinician) return
    void action.run(signal => service.book(patient.id, clinician, bookable, signal), result => {
      refresh()
      return prefix + 'Appointment booked for ' + patient.name + ' on ' + formatHospitalDate(result.startsAt) + ' at ' + slotTime(result) + '.'
    }, refreshOnConflict)
  }

  return <>
    <Card>
      <h2>Doctor and date</h2>
      <div className="admin-filters">
        <Resource resource={departments} loading="Loading departments…">{rows => rows.length ?
          <SelectField label="Department" value={department} disabled={action.busy} onChange={event => {
            setDepartment(event.target.value); setClinician(''); resetSelection()
          }}><option value="">Select a department</option>{rows.map(row => <option key={row.id}>{row.name}</option>)}</SelectField>
          : <p role="status">No active departments are available.</p>}</Resource>
        <Resource resource={doctors} loading="Loading doctors…">{rows => rows.length ?
          <SelectField label="Doctor" value={clinician} disabled={action.busy} onChange={event => {
            setClinician(event.target.value); resetSelection()
          }}><option value="">Select a doctor</option>{rows.map(row => <option key={row.id} value={row.id}>{row.displayName}</option>)}</SelectField>
          : <p role="status">No doctors are available in this department.</p>}</Resource>
        <DateField label="Appointment date (hospital time)" value={date} today={today} disabled={action.busy}
          error={date && !isDateOnly(date) ? 'Enter a valid appointment date.' : undefined}
          onValueChange={value => { setDate(value); resetSelection() }} />
      </div>
    </Card>
    {access.book && !access.findPatients && <MissingPermission permissions={['searchPatients']} subject="Booking an appointment" />}
    {access.book && access.findPatients && <Card>
      <h2>Book an appointment</h2>
      <PatientPicker service={service} disabled={action.busy} selected={patient} onSelect={setPatient} />
      <form className="admin-filters" onSubmit={book}>
        {date && date < today && <p className="muted">Choose today or a future date to book an appointment.</p>}
        <SlotPicker slots={slots} selected={bookable ?? null} onChange={setSlot} disabled={action.busy} />
        <div className="admin-actions"><Button type="submit" loading={action.busy} disabled={action.busy || !patient || !bookable || !clinician}>Book appointment</Button></div>
      </form>
    </Card>}
    {!access.view && (access.cancel || access.reschedule || access.checkIn)
      && <MissingPermission permissions={['viewAppointments']} subject="Selecting an existing appointment" />}
    {access.view && <Card>
      <h2 id="appointments-table">Appointments for selected doctor</h2>
      {access.checkIn && !examinations && <p className="muted">Check-in is unavailable in this release.</p>}
      {!clinician || !isDateOnly(date) ? <p className="muted">Select a doctor and date to view appointments.</p>
        : <Resource resource={schedule} loading="Loading appointments…">{rows => rows.length
          ? <DailyTimeline rows={rows} labelledBy="appointments-table" actions={row =>
              <AppointmentRowActions status={row.status} busy={action.busy} checkInUnavailable={access.checkIn && !examinations && date === today}
                onCancel={access.cancel ? () => {
                  confirm({ title: 'Cancel appointment?', description: 'Cancel the appointment for ' + row.patientName + ' at ' + slotTime(row) + '.',
                    action: 'Cancel appointment', danger: true }, () => void action.run(signal => service.cancel(row.id, signal), () => {
                    setMove(null); refresh(); return prefix + 'Appointment cancelled for ' + row.patientName + '.'
                  }, refreshOnConflict))
                } : undefined}
                onReschedule={access.reschedule ? () => {
                  setMove(row); setTargetDate(date >= today ? date : today); setTargetSlot(null); action.clear()
                } : undefined}
                onCheckIn={demo && examinations && date === today ? () => {
                  void action.run(() => examinations.checkIn(row.id), () => { refresh(); return 'Demo: Patient checked in and marked Waiting.' }, refreshOnConflict)
                } : undefined} />} /> : <p role="status">No appointments match this doctor and date.</p>}</Resource>}
    </Card>}
    {move && <Card><h2>Reschedule appointment</h2>
      <p>{move.patientName} · {move.clinicianName} · Current appointment {formatHospitalDate(move.startsAt)} at {slotTime(move)}</p>
      <form className="admin-filters" onSubmit={event => {
        event.preventDefault()
        if (!reschedulable) return
        void action.run(signal => service.move(move.id, reschedulable, signal), result => {
          setMove(null); refresh()
          return prefix + 'Appointment moved from ' + formatHospitalDate(move.startsAt) + ' at ' + slotTime(move)
            + ' to ' + formatHospitalDate(result.startsAt) + ' at ' + slotTime(result) + '.'
        }, refreshOnConflict)
      }}>
        <DateField label="New appointment date" min={today} today={today} value={targetDate} disabled={action.busy}
          error={targetDate && !isDateOnly(targetDate) ? 'Enter a valid appointment date.' : undefined}
          onValueChange={value => { setTargetDate(value); setTargetSlot(null) }} />
        <SlotPicker slots={moveSlots} selected={reschedulable ?? null} onChange={setTargetSlot} disabled={action.busy} />
        <div className="admin-actions"><Button type="submit" disabled={action.busy || !reschedulable}>Save new time</Button>
          <Button variant="secondary" disabled={action.busy} onClick={() => setMove(null)}>Close rescheduling</Button></div>
      </form>
    </Card>}
  </>
}
