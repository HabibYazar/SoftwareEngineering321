import { useCallback, useState, type FormEvent } from 'react'
import { appointmentsPath } from '../auth/routing'
import { DateField } from '../components/DateField'
import { useFeedback } from '../components/FeedbackProvider'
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

export function AppointmentsPage({ service, examinations, demo, canCheckIn, refreshVersion = 0, reportRefresh }: {
  service: AppointmentService | null; examinations: ExaminationService | null; demo: boolean; canCheckIn: boolean
  refreshVersion?: number; reportRefresh?: RefreshReport
}) {
  return <WorkflowPage path={appointmentsPath} demo={demo}>
    {service ? <AppointmentWorkflow service={service} examinations={canCheckIn ? examinations : null} demo={demo} 
      refreshVersion={refreshVersion} reportRefresh={reportRefresh} />
      : <Alert>The appointment service is unavailable for this sign-in.</Alert>}
  </WorkflowPage>
}

export function AppointmentRowActions({ status, busy, onCancel, onReschedule, onCheckIn }: {
  status: AppointmentStatus; busy: boolean; onCancel: () => void; onReschedule: () => void; onCheckIn?: () => void
}) {
  return <div className="admin-actions">{status === 'SCHEDULED' ? <>
    <Button variant="danger" disabled={busy} onClick={onCancel}>Cancel</Button>
    <Button variant="secondary" disabled={busy} onClick={onReschedule}>Reschedule</Button>
    {onCheckIn && <Button variant="secondary" disabled={busy} onClick={onCheckIn}>Check in</Button>}
  </> : <span className="muted">—</span>}</div>
}

function AppointmentWorkflow({ service, examinations, demo, refreshVersion, reportRefresh }: {
  service: AppointmentService; examinations: ExaminationService | null; demo: boolean
  refreshVersion: number; reportRefresh?: RefreshReport
}) {
  const today = hospitalDate()
  const [department, setDepartment] = useState('')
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
  const doctors = useResource(department ? loadDoctors : null, refreshVersion)
  const loadSchedule = useCallback((signal: AbortSignal) => service.schedule({ clinicianId: clinician, date }, signal), [service, clinician, date])
  const version = revision + refreshVersion
  const schedule = useResource(clinician && isDateOnly(date) ? loadSchedule : null, version)
  const slots = useDaySlots(service, clinician, date, version)
  const moveSlots = useDaySlots(service, move?.clinicianId ?? '', targetDate, version)
  const bookable = bookableSlot(slots, slot)
  const reschedulable = bookableSlot(moveSlots, targetSlot)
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

  return <div className="appointment-layout">
    <Card>
      <h2>Book an Appointment</h2>
      <div className="booking-form">
        <section className="booking-step" aria-labelledby="booking-doctor">
          <h3 id="booking-doctor">1. Doctor and date</h3>
          <div className="booking-fields">
            <Resource resource={departments} loading="Loading departments…">{rows => rows.length ?
              <SelectField label="Department" value={department} disabled={action.busy} onChange={event => {
                setDepartment(event.target.value); setClinician(''); resetSelection()
              }}><option value="">Select a department</option>{rows.map(row => <option key={row.id}>{row.name}</option>)}</SelectField>
              : <p role="status">No active departments are available.</p>}</Resource>
            {doctors.state.status === 'success' && doctors.state.data.length === 0
              ? <p role="status">No doctors are available in this department.</p>
              : doctors.state.status === 'error' ? <Resource resource={doctors}>{() => null}</Resource>
              : <SelectField label="Doctor" value={clinician} disabled={action.busy || doctors.state.status !== 'success'} onChange={event => {
                setClinician(event.target.value); resetSelection()
              }}><option value="">{doctors.state.status === 'loading' ? 'Loading doctors…' : department ? 'Select a doctor' : 'Select a department first'}</option>
                {doctors.state.status === 'success' && doctors.state.data.map(row => <option key={row.id} value={row.id}>{row.displayName}</option>)}</SelectField>}
            <DateField label="Appointment date" value={date} today={today} disabled={action.busy}
              error={date && !isDateOnly(date) ? 'Enter a valid appointment date.' : undefined}
              onValueChange={value => { setDate(value); resetSelection() }} />
          </div>
        </section>
        <section className="booking-step" aria-labelledby="booking-patient">
          <h3 id="booking-patient">2. Patient</h3>
          <PatientPicker service={service} disabled={action.busy} selected={patient} onSelect={setPatient} />
        </section>
        <form className="booking-step" aria-labelledby="booking-time" onSubmit={book}>
          <h3 id="booking-time">3. Time</h3>
          {!clinician ? <p className="muted">Select a doctor to see the time slots.</p>
            : date && date < today ? <p className="muted">Choose today or a future date to book an appointment.</p>
            : <SlotPicker slots={slots} selected={bookable} onChange={setSlot} disabled={action.busy} />}
          <div className="booking-actions">
            {patient && bookable && <p className="muted">{patient.name} · {formatHospitalDate(bookable.startsAt)}, {slotTime(bookable)}</p>}
            <Button type="submit" loading={action.busy} disabled={action.busy || !patient || !bookable || !clinician}>Book appointment</Button>
          </div>
        </form>
      </div>
    </Card>
    <div className="sprint-stack">
      {move && <Card><h2>Reschedule Appointment</h2>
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
      <Card>
        <h2 id="appointments-table">{clinician && isDateOnly(date) ? 'Appointments on ' + formatDateOnly(date) : 'Appointments'}</h2>
        {!clinician || !isDateOnly(date) ? <p className="muted">Select a doctor and date to view appointments.</p>
          : <Resource resource={schedule} loading="Loading appointments…">{rows => rows.length
            ? <DailyTimeline rows={rows} labelledBy="appointments-table" actions={row =>
                <AppointmentRowActions status={row.status} busy={action.busy}
                  onCancel={() => {
                    confirm({ title: 'Cancel appointment?', description: 'Cancel the appointment for ' + row.patientName + ' at ' + slotTime(row) + '.',
                      action: 'Cancel appointment', danger: true }, () => void action.run(signal => service.cancel(row.id, signal), () => {
                      setMove(null); refresh(); return prefix + 'Appointment cancelled for ' + row.patientName + '.'
                    }, refreshOnConflict))
                  }}
                  onReschedule={() => {
                    setMove(row); setTargetDate(date >= today ? date : today); setTargetSlot(null); action.clear()
                  }}
                  onCheckIn={demo && examinations && date === today ? () => {
                    void action.run(() => examinations.checkIn(row.id), () => { refresh(); return 'Demo: Patient checked in and marked Waiting.' }, refreshOnConflict)
                  } : undefined} />} /> : <p role="status">No appointments match this doctor and date.</p>}</Resource>}
      </Card>
    </div>
  </div>
}
