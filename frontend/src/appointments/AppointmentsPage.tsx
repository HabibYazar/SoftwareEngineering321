import { useCallback, useState, type FormEvent } from 'react'
import { DateField } from '../components/DateField'
import { useFeedback } from '../components/FeedbackProvider'
import { isDateOnly } from '../components/dateOnly'
import { useResource } from '../components/useResource'
import { Alert, Button, Card, TextField } from '../components/ui'
import { validatePatientQuery, type PatientQuery, type SearchMode } from '../patients/search/model'
import type { ExaminationService } from '../sprintWorkflows/model'
import { WorkflowError } from '../sprintWorkflows/http'
import { Resource, SelectField, useAction, WorkflowPage } from '../sprintWorkflows/ui'
import { formatHospitalDate, hospitalDate, slotTime, statusLabel, type AppointmentService, type AppointmentStatus, type PatientChoice, type ScheduleItem, type Slot } from './model'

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
        <option value="">Select a patient</option>{rows.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}
      </SelectField>
      : <p role="status">No patients match this search.</p>}</Resource>
  </>
}

function SlotPicker({ service, clinicianId, date, selected, disabled, onChange, revision }: {
  service: AppointmentService; clinicianId: string; date: string; selected: Slot | null; disabled: boolean
  onChange: (slot: Slot | null) => void; revision: number
}) {
  const load = useCallback((signal: AbortSignal) => service.available(clinicianId, date, signal), [service, clinicianId, date])
  const slots = useResource(clinicianId && isDateOnly(date) && date >= hospitalDate() ? load : null, revision)
  // Saat listesi formun tüm satırını kullanır; dar sütunda seçenek metni kesilmez.
  return <div className="slot-picker"><Resource resource={slots} loading="Checking available time slots…">{rows => rows.length
    ? <SelectField label="Available 15-minute slot (hospital time)" value={selected?.startsAt ?? ''} disabled={disabled}
      onChange={event => onChange(rows.find(slot => slot.startsAt === event.target.value) ?? null)}>
      <option value="">Select an available time</option>
      {rows.map(slot => <option key={slot.startsAt} value={slot.startsAt}>{slotTime(slot)}</option>)}
    </SelectField>
    : <p role="status">No available slots for this date.</p>}</Resource></div>
}

export function AppointmentsPage({ service, examinations, demo, canCheckIn }: {
  service: AppointmentService | null; examinations: ExaminationService | null; demo: boolean; canCheckIn: boolean
}) {
  return <WorkflowPage title="Appointments" description={canCheckIn ? 'Book, cancel, reschedule or check in a patient.' : 'Book, cancel or reschedule appointments.'} demo={demo}>
    {service ? <AppointmentWorkflow service={service} examinations={canCheckIn ? examinations : null} demo={demo} canCheckIn={canCheckIn} />
      : <Alert>Appointments are unavailable with this development sign-in. Enable the sprint demo to use synthetic records.</Alert>}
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

function AppointmentWorkflow({ service, examinations, demo, canCheckIn }: {
  service: AppointmentService; examinations: ExaminationService | null; demo: boolean; canCheckIn: boolean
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
  const departments = useResource(loadDepartments)
  const loadDoctors = useCallback((signal: AbortSignal) => service.clinicians(department, signal), [service, department])
  const doctors = useResource(department ? loadDoctors : null)
  const loadSchedule = useCallback((signal: AbortSignal) => service.schedule({ clinicianId: clinician, date }, signal), [service, clinician, date])
  const schedule = useResource(clinician && isDateOnly(date) ? loadSchedule : null, revision)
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
    if (!patient || !slot || !clinician) return
    void action.run(signal => service.book(patient.id, clinician, slot, signal), result => {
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
    <Card>
      <h2>Book an appointment</h2>
      <PatientPicker service={service} disabled={action.busy} selected={patient} onSelect={setPatient} />
      <form className="admin-filters" onSubmit={book}>
        {date && date < today && <p className="muted">Choose today or a future date to book an appointment.</p>}
        <SlotPicker service={service} clinicianId={clinician} date={date} selected={slot} onChange={setSlot} revision={revision} disabled={action.busy} />
        <div className="admin-actions"><Button type="submit" loading={action.busy} disabled={action.busy || !patient || !slot || !clinician}>Book appointment</Button></div>
      </form>
    </Card>
    <Card>
      <h2 id="appointments-table">Appointments for selected doctor</h2>
      {canCheckIn && !examinations && <p className="muted">Check-in is unavailable in this release.</p>}
      {!clinician || !isDateOnly(date) ? <p className="muted">Select a doctor and date to view appointments.</p>
        : <Resource resource={schedule} loading="Loading appointments…">{rows => rows.length
          ? <div className="table-scroll" role="region" aria-labelledby="appointments-table" tabIndex={0}>
            <table className="data-table"><thead><tr><th scope="col">Patient</th><th scope="col">Hospital time</th>
              <th scope="col">Status</th><th scope="col">Actions</th></tr></thead>
            <tbody>{rows.map(row => <tr key={row.id}><th scope="row">{row.patientName}</th>
              <td><time dateTime={row.startsAt}>{slotTime(row)}</time></td><td className="nowrap">{statusLabel[row.status]}</td>
              <td><AppointmentRowActions status={row.status} busy={action.busy}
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
                } : undefined} /></td></tr>)}</tbody></table>
          </div> : <p role="status">No appointments match this doctor and date.</p>}</Resource>}
    </Card>
    {move && <Card><h2>Reschedule appointment</h2>
      <p>{move.patientName} · {move.clinicianName} · Current appointment {formatHospitalDate(move.startsAt)} at {slotTime(move)}</p>
      <form className="admin-filters" onSubmit={event => {
        event.preventDefault()
        if (!targetSlot) return
        void action.run(signal => service.move(move.id, targetSlot, signal), result => {
          setMove(null); refresh()
          return prefix + 'Appointment moved from ' + formatHospitalDate(move.startsAt) + ' at ' + slotTime(move)
            + ' to ' + formatHospitalDate(result.startsAt) + ' at ' + slotTime(result) + '.'
        }, refreshOnConflict)
      }}>
        <DateField label="New appointment date" min={today} today={today} value={targetDate} disabled={action.busy}
          error={targetDate && !isDateOnly(targetDate) ? 'Enter a valid appointment date.' : undefined}
          onValueChange={value => { setTargetDate(value); setTargetSlot(null) }} />
        <SlotPicker service={service} clinicianId={move.clinicianId} date={targetDate} selected={targetSlot} onChange={setTargetSlot}
          revision={revision} disabled={action.busy} />
        <div className="admin-actions"><Button type="submit" disabled={action.busy || !targetSlot}>Save new time</Button>
          <Button variant="secondary" disabled={action.busy} onClick={() => setMove(null)}>Close rescheduling</Button></div>
      </form>
    </Card>}
  </>
}
