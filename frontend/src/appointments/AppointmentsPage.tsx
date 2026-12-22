import { useCallback, useState, type FormEvent } from 'react'
import { appointmentsPath } from '../auth/routing'
import { DateField } from '../components/DateField'
import { useFeedback } from '../components/FeedbackProvider'
import { MissingPermission } from '../components/MissingPermission'
import { useReportRefresh, type RefreshReport } from '../components/refreshFeedback'
import { formatDateOnly, isDateOnly } from '../components/dateOnly'
import { useResource } from '../components/useResource'
import { Alert, Button, Card } from '../components/ui'
import { PatientPicker } from '../patients/PatientPicker'
import type { ExaminationService } from '../sprintWorkflows/model'
import { WorkflowError } from '../sprintWorkflows/http'
import { Resource, SelectField, useAction, WorkflowPage } from '../sprintWorkflows/ui'
import { DailyTimeline } from './DailyTimeline'
import { formatHospitalDate, hospitalDate, slotTime, type AppointmentService, type AppointmentStatus, type DaySlot, type PatientChoice, type ScheduleItem } from './model'
import { bookableSlot, SlotPicker, useDaySlots } from './SlotPicker'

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
  const canCheckIn = access.checkIn && examinations !== null
  return <WorkflowPage path={appointmentsPath} description={describeAppointmentAccess({ ...access, checkIn: canCheckIn })} demo={demo}>
    {service ? <AppointmentWorkflow service={service} examinations={canCheckIn ? examinations : null} demo={demo} access={access}
      refreshVersion={refreshVersion} reportRefresh={reportRefresh} />
      : <Alert>The appointment service is unavailable for this sign-in.</Alert>}
  </WorkflowPage>
}

export function AppointmentRowActions({ status, busy, onCancel, onReschedule, onCheckIn }: {
  status: AppointmentStatus; busy: boolean; onCancel?: () => void; onReschedule?: () => void; onCheckIn?: () => void
}) {
  const available = onCancel || onReschedule || onCheckIn
  return <div className="admin-actions">{status === 'SCHEDULED' && available ? <>
    {onCancel && <Button variant="danger" disabled={busy} onClick={onCancel}>Cancel</Button>}
    {onReschedule && <Button variant="secondary" disabled={busy} onClick={onReschedule}>Reschedule</Button>}
    {onCheckIn && <Button variant="secondary" disabled={busy} onClick={onCheckIn}>Check in</Button>}
  </> : <span className="muted">—</span>}</div>
}

function AppointmentWorkflow({ service, examinations, demo, access, refreshVersion, reportRefresh }: {
  service: AppointmentService; examinations: ExaminationService | null; demo: boolean; access: AppointmentAccess
  refreshVersion: number; reportRefresh?: RefreshReport
}) {
  const today = hospitalDate()
  const [department, setDepartment] = useState('')
  const [historyMode, setHistoryMode] = useState(false)
  const [clinician, setClinician] = useState('')
  const [date, setDate] = useState(today)
  const [patient, setPatient] = useState<PatientChoice | null>(null)
  const [slot, setSlot] = useState<DaySlot | null>(null)
  const [move, setMove] = useState<ScheduleItem | null>(null)
  const [targetDate, setTargetDate] = useState(today)
  const [targetSlot, setTargetSlot] = useState<DaySlot | null>(null)
  const [revision, setRevision] = useState(0)
  const action = useAction()
  const { confirm } = useFeedback()
  const loadDepartments = useCallback((signal: AbortSignal) => service.departments(signal), [service])
  const departments = useResource(loadDepartments, refreshVersion)
  const loadDoctors = useCallback((signal: AbortSignal) => service.clinicians(department, signal), [service, department])
  const doctors = useResource(!historyMode && department ? loadDoctors : null, refreshVersion)
  const loadHistory = useCallback(
    (signal: AbortSignal) => service.historicalClinicians!(signal), [service])
  const historicalDoctors = useResource(
    historyMode && access.view && service.historicalClinicians ? loadHistory : null,
    refreshVersion)
  const loadSchedule = useCallback((signal: AbortSignal) => service.schedule({ clinicianId: clinician, date }, signal), [service, clinician, date])
  const version = revision + refreshVersion
  const schedule = useResource(access.view && clinician && isDateOnly(date) ? loadSchedule : null, version)
  const canBook = !historyMode && access.book && access.findPatients
  const slots = useDaySlots(service, canBook ? clinician : '', date, version)
  const moveSlots = useDaySlots(service, move?.clinicianId ?? '', targetDate, version)
  const bookable = bookableSlot(slots, slot)
  const reschedulable = bookableSlot(moveSlots, targetSlot)
  const states = [departments, doctors, historicalDoctors, schedule, slots, moveSlots].map(resource => resource.state.status)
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

  return <div className="appointment-layout">
    <Card>
      <h2>{canBook ? 'Book an Appointment' : 'Find Appointments'}</h2>
      {access.book && !access.findPatients && <MissingPermission permissions={['searchPatients']} subject="Booking an appointment" />}
      <div className="booking-form">
        <section className="booking-step" aria-labelledby="booking-doctor">
          <h3 id="booking-doctor">{canBook ? '1. ' : ''}Doctor and date</h3>
          {access.view && service.historicalClinicians && <Button
            variant="secondary" disabled={action.busy}
            onClick={() => {
              setHistoryMode(value => !value)
              setClinician('')
              resetSelection()
            }}>
            {historyMode ? 'Back to active doctors' : 'Find appointments of historical doctors'}
          </Button>}
          {historyMode && <p className="muted">
            Historical lookup only. Appointments can be viewed and cancelled; new bookings and rescheduling are unavailable in this mode.
          </p>}
          <div className="booking-fields">
            {!historyMode && <Resource resource={departments} loading="Loading departments…">{rows => rows.length ?
              <SelectField label="Department" value={department} disabled={action.busy} onChange={event => {
                setDepartment(event.target.value); setClinician(''); resetSelection()
              }}><option value="">Select a department</option>{rows.map(row => <option key={row.id}>{row.name}</option>)}</SelectField>
              : <p role="status">No active departments are available.</p>}</Resource>}
            {historyMode && <Resource resource={historicalDoctors} loading="Loading historical doctors…">
              {rows => <SelectField label="Doctor with appointment history"
                value={clinician} disabled={action.busy}
                onChange={event => { setClinician(event.target.value); resetSelection() }}>
                <option value="">Select a doctor</option>
                {rows.map(row => <option key={row.id} value={row.id}>{row.displayName}</option>)}
              </SelectField>}
            </Resource>}
            {!historyMode && (doctors.state.status === 'success' && doctors.state.data.length === 0
              ? <p role="status">No doctors are available in this department.</p>
              : doctors.state.status === 'error' ? <Resource resource={doctors}>{() => null}</Resource>
              : <SelectField label="Doctor" value={clinician} disabled={action.busy || doctors.state.status !== 'success'} onChange={event => {
                setClinician(event.target.value); resetSelection()
              }}><option value="">{doctors.state.status === 'loading' ? 'Loading doctors…' : department ? 'Select a doctor' : 'Select a department first'}</option>
                {doctors.state.status === 'success' && doctors.state.data.map(row => <option key={row.id} value={row.id}>{row.displayName}</option>)}</SelectField>)}
            <DateField label="Appointment date" value={date} today={today} disabled={action.busy}
              error={date && !isDateOnly(date) ? 'Enter a valid appointment date.' : undefined}
              onValueChange={value => { setDate(value); resetSelection() }} />
          </div>
        </section>
        {canBook && <section className="booking-step" aria-labelledby="booking-patient">
          <h3 id="booking-patient">2. Patient</h3>
          <PatientPicker service={service} disabled={action.busy} selected={patient} onSelect={setPatient} />
        </section>}
        {canBook && <form className="booking-step" aria-labelledby="booking-time" onSubmit={book}>
          <h3 id="booking-time">3. Time</h3>
          {!clinician ? <p className="muted">Select a doctor to see the time slots.</p>
            : date && date < today ? <p className="muted">Choose today or a future date to book an appointment.</p>
            : <SlotPicker slots={slots} selected={bookable} onChange={setSlot} disabled={action.busy} />}
          <div className="booking-actions">
            {patient && bookable && <p className="muted">{patient.name} · {formatHospitalDate(bookable.startsAt)}, {slotTime(bookable)}</p>}
            <Button type="submit" loading={action.busy} disabled={action.busy || !patient || !bookable || !clinician}>Book appointment</Button>
          </div>
        </form>}
      </div>
    </Card>
    <div className="sprint-stack">
      {move && access.reschedule && <Card><h2>Reschedule Appointment</h2>
        <p>{move.patientName} · {move.clinicianName} · Currently {formatHospitalDate(move.startsAt)}, {slotTime(move)}</p>
        <form className="booking-form" onSubmit={event => {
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
          <SlotPicker slots={moveSlots} selected={reschedulable} onChange={setTargetSlot} disabled={action.busy} />
          <div className="booking-actions"><Button variant="secondary" disabled={action.busy} onClick={() => setMove(null)}>Close</Button>
            <Button type="submit" disabled={action.busy || !reschedulable}>Save new time</Button></div>
        </form>
      </Card>}
      {!access.view && (access.cancel || access.reschedule || access.checkIn)
        && <MissingPermission permissions={['viewAppointments']} subject="Selecting an existing appointment" />}
      {access.view && <Card>
        <h2 id="appointments-table">{clinician && isDateOnly(date) ? 'Appointments on ' + formatDateOnly(date) : 'Appointments'}</h2>
        {!clinician || !isDateOnly(date) ? <p className="muted">Select a doctor and date to view appointments.</p>
          : <Resource resource={schedule} loading="Loading appointments…">{rows => rows.length
            ? <DailyTimeline rows={rows} labelledBy="appointments-table" actions={row =>
                <AppointmentRowActions status={row.status} busy={action.busy}
                  onCancel={access.cancel ? () => {
                    confirm({ title: 'Cancel appointment?', description: 'Cancel the appointment for ' + row.patientName + ' at ' + slotTime(row) + '.',
                      action: 'Cancel appointment', danger: true }, () => void action.run(signal => service.cancel(row.id, signal), () => {
                      setMove(null); refresh(); return prefix + 'Appointment cancelled for ' + row.patientName + '.'
                    }, refreshOnConflict))
                  } : undefined}
                  onReschedule={access.reschedule && !historyMode ? () => {
                    setMove(row); setTargetDate(date >= today ? date : today); setTargetSlot(null); action.clear()
                  } : undefined}
                  onCheckIn={demo && examinations && date === today ? () => {
                    void action.run(() => examinations.checkIn(row.id), () => { refresh(); return 'Demo: Patient checked in and marked Waiting.' }, refreshOnConflict)
                  } : undefined} />} /> : <p role="status">No appointments match this doctor and date.</p>}</Resource>}
      </Card>}
    </div>
  </div>
}
