import { locale, t } from '../i18n/language'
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
import { formatHospitalDate, hospitalDate, mayCheckIn, mayMarkNoShow, slotTime, type AppointmentService, type AppointmentStatus, type DaySlot, type PatientChoice, type ScheduleItem } from './model'
import { bookableSlot, SlotPicker, useDaySlots } from './SlotPicker'

// Her işlem ayrı bir izindir. İzni olmayan işlem ve bölüm ekranda yer almaz.
export interface AppointmentAccess {
  view: boolean; book: boolean; cancel: boolean; reschedule: boolean; checkIn: boolean; findPatients: boolean
}

export function describeAppointmentAccess({ book, cancel, reschedule, checkIn }: AppointmentAccess) {
  const actions = [book && t('book'), cancel && t('cancel'), reschedule && t('reschedule'), checkIn && t('check in')].filter(Boolean) as string[]
  const last = actions.pop()
  if (!last) return t('Review the appointments of a doctor.')
  const text = actions.length ? t('{0} or {1}', actions.join(', '), last) : last
  return (checkIn ? t('{0} a patient.', text[0].toLocaleUpperCase(locale()) + text.slice(1)) : t('{0} appointments.', text[0].toLocaleUpperCase(locale()) + text.slice(1)))
}

export function AppointmentsPage({ service, examinations, demo, access, refreshVersion = 0, reportRefresh }: {
  service: AppointmentService | null; examinations: ExaminationService | null; demo: boolean; access: AppointmentAccess
  refreshVersion?: number; reportRefresh?: RefreshReport
}) {
  // US-16 (#361): arrival is recorded through the appointment service; the demo keeps its examination service path.
  const canCheckIn = access.checkIn && (examinations !== null || Boolean(service?.checkIn))
  return <WorkflowPage path={appointmentsPath} description={describeAppointmentAccess({ ...access, checkIn: canCheckIn })} demo={demo}>
    {service ? <AppointmentWorkflow service={service} examinations={canCheckIn ? examinations : null} demo={demo} access={access}
      refreshVersion={refreshVersion} reportRefresh={reportRefresh} />
      : <Alert>{t('The appointment service is unavailable for this sign-in.')}</Alert>}
  </WorkflowPage>
}

export function AppointmentRowActions({ status, busy, onCancel, onReschedule, onCheckIn, onNoShow }: {
  status: AppointmentStatus; busy: boolean; onCancel?: () => void; onReschedule?: () => void; onCheckIn?: () => void
  onNoShow?: () => void
}) {
  const scheduled = status === 'SCHEDULED' && (onCancel || onReschedule || onCheckIn || onNoShow)
  // US-12, US-16 (#112, FR-16.4): a waiting patient who leaves is cancelled like a scheduled one, but never moved.
  const cancellable = (status === 'SCHEDULED' || status === 'WAITING') && onCancel
  // US-16 (#361): a No-Show patient who comes late the same day can still be checked in.
  const lateArrival = status === 'NO_SHOW' && onCheckIn
  return <div className="admin-actions">{scheduled || cancellable || lateArrival ? <>
    {cancellable && <Button variant="danger" disabled={busy} onClick={onCancel}>{t('Cancel|appointment')}</Button>}
    {scheduled && onReschedule && <Button variant="secondary" disabled={busy} onClick={onReschedule}>{t('Reschedule')}</Button>}
    {(scheduled || lateArrival) && onCheckIn && <Button variant="secondary" disabled={busy} onClick={onCheckIn}>{t('Check in')}</Button>}
    {scheduled && onNoShow && <Button variant="secondary" disabled={busy} onClick={onNoShow}>{t('No-Show')}</Button>}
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
  // FR-12.8: only the server knows who can still be booked; an older answer without the flag marks nobody.
  const unavailable = historyMode && historicalDoctors.state.status === 'success'
    && historicalDoctors.state.data.some(row => row.id === clinician && row.bookable === false)
  const states = [departments, doctors, historicalDoctors, schedule, slots, moveSlots].map(resource => resource.state.status)
  useReportRefresh(reportRefresh, refreshVersion, action.busy || states.includes('loading') ? 'loading' : states.includes('error') ? 'error' : 'success', demo)
  const prefix = demo ? t('Demo:') + ' ' : ''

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
      return t('{0}Appointment booked for {1} on {2} at {3}.', prefix, patient.name, formatHospitalDate(result.startsAt), slotTime(result))
    }, refreshOnConflict)
  }

  return <div className="appointment-layout">
    <Card>
      <h2>{canBook ? t('Book an Appointment') : t('Find Appointments')}</h2>
      {access.book && !access.findPatients && <MissingPermission permissions={['searchPatients']} subject={t('Booking an appointment')} />}
      <div className="booking-form">
        <section className="booking-step" aria-labelledby="booking-doctor">
          <h3 id="booking-doctor">{canBook ? t('1. Doctor and date') : t('Doctor and date')}</h3>
          {access.view && service.historicalClinicians && <Button
            variant="secondary" disabled={action.busy}
            onClick={() => {
              setHistoryMode(value => !value)
              setClinician('')
              resetSelection()
            }}>
            {historyMode ? t('Back to active doctors') : t('Search the appointments of all doctors')}
          </Button>}
          {historyMode && <p className="muted">
            {t('This view is for searching only. Appointments can be viewed and cancelled; new bookings and rescheduling are unavailable in this view.')}
          </p>}
          <div className="booking-fields">
            {!historyMode && <Resource resource={departments} loading={t('Loading departments…')}>{rows => rows.length ?
              <SelectField label={t('Department')} value={department} disabled={action.busy} onChange={event => {
                setDepartment(event.target.value); setClinician(''); resetSelection()
              }}><option value="">{t('Select a department')}</option>{rows.map(row => <option key={row.id}>{row.name}</option>)}</SelectField>
              : <p role="status">{t('No active departments are available.')}</p>}</Resource>}
            {historyMode && <Resource resource={historicalDoctors} loading={t('Loading all doctors…')}>
              {rows => <SelectField label={t('Doctor with appointment history')}
                value={clinician} disabled={action.busy}
                onChange={event => { setClinician(event.target.value); resetSelection() }}>
                <option value="">{t('Select a doctor')}</option>
                {rows.map(row => <option key={row.id} value={row.id}>
                  {row.bookable === false ? t('{0} (no longer available)', row.displayName) : row.displayName}</option>)}
              </SelectField>}
            </Resource>}
            {!historyMode && (doctors.state.status === 'success' && doctors.state.data.length === 0
              ? <p role="status">{t('No doctors are available in this department.')}</p>
              : doctors.state.status === 'error' ? <Resource resource={doctors}>{() => null}</Resource>
              : <SelectField label={t('Doctor')} value={clinician} disabled={action.busy || doctors.state.status !== 'success'} onChange={event => {
                setClinician(event.target.value); resetSelection()
              }}><option value="">{doctors.state.status === 'loading' ? t('Loading doctors…') : department ? t('Select a doctor') : t('Select a department first')}</option>
                {doctors.state.status === 'success' && doctors.state.data.map(row => <option key={row.id} value={row.id}>{row.displayName}</option>)}</SelectField>)}
            <DateField label={t('Appointment date')} value={date} today={today} disabled={action.busy}
              error={date && !isDateOnly(date) ? t('Enter a valid appointment date.') : undefined}
              onValueChange={value => { setDate(value); resetSelection() }} />
          </div>
          {unavailable && <Alert tone="warning">{t('This doctor is no longer available for appointments. Existing appointments can be viewed and cancelled, but not booked or moved.')}</Alert>}
        </section>
        {canBook && <section className="booking-step" aria-labelledby="booking-patient">
          <h3 id="booking-patient">{t('2. Patient')}</h3>
          <PatientPicker service={service} disabled={action.busy} selected={patient} onSelect={setPatient} />
        </section>}
        {canBook && <form className="booking-step" aria-labelledby="booking-time" onSubmit={book}>
          <h3 id="booking-time">{t('3. Time')}</h3>
          {!clinician ? <p className="muted">{t('Select a doctor to see the time slots.')}</p>
            : date && date < today ? <p className="muted">{t('Choose today or a future date to book an appointment.')}</p>
            : <SlotPicker slots={slots} selected={bookable} onChange={setSlot} disabled={action.busy} />}
          <div className="booking-actions">
            {patient && bookable && <p className="muted">{patient.name} · {formatHospitalDate(bookable.startsAt)}, {slotTime(bookable)}</p>}
            <Button type="submit" loading={action.busy} disabled={action.busy || !patient || !bookable || !clinician}>{t('Book appointment')}</Button>
          </div>
        </form>}
      </div>
    </Card>
    <div className="sprint-stack">
      {move && access.reschedule && <Card><h2>{t('Reschedule Appointment')}</h2>
        <p>{t('{0} · {1} · Currently {2}, {3}', move.patientName, move.clinicianName, formatHospitalDate(move.startsAt), slotTime(move))}</p>
        <form className="booking-form" onSubmit={event => {
          event.preventDefault()
          if (!reschedulable) return
          void action.run(signal => service.move(move.id, reschedulable, signal), result => {
            setMove(null); refresh()
            return t('{0}Appointment moved from {1} at {2} to {3} at {4}.', prefix, formatHospitalDate(move.startsAt), slotTime(move), formatHospitalDate(result.startsAt), slotTime(result))
          }, refreshOnConflict)
        }}>
          <DateField label={t('New appointment date')} min={today} today={today} value={targetDate} disabled={action.busy}
            error={targetDate && !isDateOnly(targetDate) ? t('Enter a valid appointment date.') : undefined}
            onValueChange={value => { setTargetDate(value); setTargetSlot(null) }} />
          <SlotPicker slots={moveSlots} selected={reschedulable} onChange={setTargetSlot} disabled={action.busy} />
          <div className="booking-actions"><Button variant="secondary" disabled={action.busy} onClick={() => setMove(null)}>{t('Close')}</Button>
            <Button type="submit" disabled={action.busy || !reschedulable}>{t('Save new time')}</Button></div>
        </form>
      </Card>}
      {!access.view && (access.cancel || access.reschedule || access.checkIn)
        && <MissingPermission permissions={['viewAppointments']} subject={t('Selecting an existing appointment')} />}
      {access.view && <Card>
        <h2 id="appointments-table">{clinician && isDateOnly(date) ? t('Appointments on {0}', formatDateOnly(date)) : t('Appointments')}</h2>
        {!clinician || !isDateOnly(date) ? <p className="muted">{t('Select a doctor and date to view appointments.')}</p>
          : <Resource resource={schedule} loading={t('Loading appointments…')}>{rows => rows.length
            ? <DailyTimeline rows={rows} labelledBy="appointments-table" actions={row =>
                <AppointmentRowActions status={row.status} busy={action.busy}
                  onCancel={access.cancel ? () => {
                    confirm({ title: t('Cancel appointment?'), description: t('Cancel the appointment for {0} at {1}.', row.patientName, slotTime(row)),
                      action: t('Cancel appointment'), danger: true }, () => void action.run(signal => service.cancel(row.id, signal), () => {
                      setMove(null); refresh(); return t('{0}Appointment cancelled for {1}.', prefix, row.patientName)
                    }, refreshOnConflict))
                  } : undefined}
                  onReschedule={access.reschedule && !historyMode ? () => {
                    setMove(row); setTargetDate(date >= today ? date : today); setTargetSlot(null); action.clear()
                  } : undefined}
                  onCheckIn={access.checkIn && service.checkIn && mayCheckIn(row, today) ? () => {
                    void action.run(signal => service.checkIn!(row.id, signal), () => {
                      refresh(); return t('{0}{1} checked in and marked Waiting.', prefix, row.patientName)
                    }, refreshOnConflict)
                  } : demo && examinations && date === today && row.status === 'SCHEDULED' ? () => {
                    void action.run(() => examinations.checkIn(row.id), () => { refresh(); return t('Demo: Patient checked in and marked Waiting.') }, refreshOnConflict)
                  } : undefined}
                  onNoShow={access.checkIn && service.markNoShow && mayMarkNoShow(row) ? () => {
                    confirm({ title: t('Mark as No-Show?'), description: t('Record that {0} did not come to the appointment at {1}. The patient can still be checked in later today.', row.patientName, slotTime(row)),
                      action: t('Mark No-Show'), danger: true }, () => void action.run(signal => service.markNoShow!(row.id, signal), () => {
                      refresh(); return t('{0}{1} marked as No-Show.', prefix, row.patientName)
                    }, refreshOnConflict))
                  } : undefined} />} /> : <p role="status">{t('No appointments match this doctor and date.')}</p>}</Resource>}
      </Card>}
    </div>
  </div>
}
