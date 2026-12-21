import { t } from '../i18n'
import { Comparison } from '../analytics/Charts'
import type { DirectoryServices } from '../staff/service'
import { useEffect, useCallback, useId, useState, type FormEvent } from 'react'
import { DateField } from '../components/DateField'
import { useFeedback } from '../components/FeedbackProvider'
import { useReportRefresh, type RefreshReport } from '../components/refreshFeedback'
import { isDateOnly } from '../components/dateOnly'
import { useResource } from '../components/useResource'
import { Alert, Button, Card, TextField } from '../components/ui'
import { patientPrefixSearch, validatePatientQuery, type PatientQuery, type SearchMode } from '../patients/search/model'
import type { ExaminationService } from '../sprintWorkflows/model'
import { WorkflowError } from '../sprintWorkflows/http'
import { Resource, SelectField, useAction, WorkflowPage } from '../sprintWorkflows/ui'
import { DailyTimeline } from './DailyTimeline'
import { chronological, formatHospitalDate, hospitalDate, slotTime, type AppointmentService, type AppointmentStatus, type PatientChoice, type ScheduleItem, type Slot } from './model'

function departmentSymbol(name: string) {
  if (/cardio|heart|kardiy/i.test(name)) return '♥'
  if (/neuro|brain|nöro/i.test(name)) return '🧠'
  if (/eye|ophthal|göz/i.test(name)) return '👁'
  if (/child|pedi|çocuk/i.test(name)) return '🧸'
  if (/ortho|ortop/i.test(name)) return '🦴'
  return '✚'
}

export function PatientPicker({ service, disabled, selected, onSelect }: {
  service: Pick<AppointmentService, 'patients'>; disabled: boolean; selected: PatientChoice | null; onSelect: (patient: PatientChoice | null) => void
}) {
  const [mode, setMode] = useState<SearchMode>('name')
  const [text, setText] = useState('')
  const [error, setError] = useState('')
  const [query, setQuery] = useState<PatientQuery | null>(null)
  const [prefix, setPrefix] = useState(true)
  const load = useCallback(async (signal: AbortSignal) => {
    if (!prefix || query?.mode !== 'name') return service.patients(query!, signal)
    const { anchor, matches } = patientPrefixSearch(query.value)
    const rows = await service.patients({ ...query, value: anchor }, signal)
    return rows.filter(row => matches({ firstName: row.name, lastName: '' }))
  }, [service, query, prefix])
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
      <SelectField label={t("Search by")} value={mode} disabled={disabled} onChange={event => {
        setMode(event.target.value as SearchMode); setText(''); clearSelection()
      }}><option value="name">{t("Patient name")}</option><option value="nationalId">{t("National ID")}</option></SelectField>
      <TextField label={t(mode === 'name' ? 'Patient name' : 'National ID')} type="search" error={t(error)} value={text} disabled={disabled}
        inputMode={mode === 'nationalId' ? 'numeric' : undefined} onChange={event => { setText(event.target.value); clearSelection() }} />
      {mode === 'name' && <label><input type="checkbox" checked={prefix} disabled={disabled}
        onChange={event => { setPrefix(event.target.checked); clearSelection() }} /> {t("Match word starts only")}</label>}
      <div className="admin-actions"><Button type="submit" disabled={disabled}>{t("Search patients")}</Button></div>
    </form>
    {selected && <strong className="patient-banner">{selected.name}</strong>}
    <Resource resource={patients} loading="Searching patients…">{rows => rows.length
      ? <SelectField label={t("Existing patient")} value={selected?.id ?? ''} disabled={disabled} onChange={event => onSelect(rows.find(row => row.id === event.target.value) ?? null)}>
        <option value="">{t("Select a patient")}</option>{rows.map(row => <option key={row.id} value={row.id}>
          {row.details ? row.name + ' · ' + row.details : row.name}
        </option>)}
      </SelectField>
      : <p role="status">{t("No patients match this search.")}</p>}</Resource>
  </>
}

async function verifySlot(service: AppointmentService, id: string, date: string, slot: Slot, signal: AbortSignal) {
  const available = await service.available(id, date, signal)
  if (!available.some(item=>item.startsAt===slot.startsAt && item.endsAt===slot.endsAt))
    throw new WorkflowError('That slot is no longer available. Choose another time.', 'SLOT_UNAVAILABLE')
}

function useAvailableSlots(service: AppointmentService, clinicianId: string, date: string, revision: number) {
  const load = useCallback((signal: AbortSignal) => service.available(clinicianId, date, signal), [service, clinicianId, date])
  const resource = useResource(clinicianId && isDateOnly(date) && date >= hospitalDate() ? load : null, revision)
  // Remember only confirmed empty dates for this doctor until the next refresh or mutation.
  const [empty, setEmpty] = useState<{ doctor: string; revision: number; dates: string[] }>()
  const result = resource.state.status === 'success' ? resource.state.data : undefined
  useEffect(() => {
    if (!result) return
    setEmpty(previous => {
      const dates = previous?.doctor === clinicianId && previous.revision === revision
        ? previous.dates.filter(day => day !== date) : []
      if (!result.length) dates.push(date)
      return { doctor: clinicianId, revision, dates }
    })
  }, [result, date, clinicianId, revision])
  return { ...resource, unavailableDates: empty?.doctor === clinicianId && empty.revision === revision ? empty.dates : [] }
}

function SlotPicker({ slots, selected, disabled, onChange }: {
  slots: ReturnType<typeof useAvailableSlots>; selected: Slot | null; disabled: boolean; onChange: (slot: Slot) => void
}) {
  const group = useId()
  return <div className="slot-picker"><Resource resource={slots} loading="Checking available time slots…">{rows => rows.length
    ? <fieldset className="slot-timeline" disabled={disabled}>
      <legend>{t("Available 15-minute slots · Türkiye Time (UTC+03:00)")}</legend>
      {['Morning', 'Afternoon', 'Evening'].map((period, index) => {
        const groupSlots = rows.filter(slot => {
          const hour = Number(slotTime(slot).split(':')[0])
          return index === (hour < 12 ? 0 : hour < 18 ? 1 : 2)
        }).sort(chronological)
        return groupSlots.length > 0 && <section key={period}><h3>{period}</h3>
        <div className="slot-blocks">{groupSlots.map(slot => <label key={slot.startsAt}>
        <input type="radio" name={group} checked={slot.startsAt === selected?.startsAt} onChange={() => onChange(slot)} />
        <time dateTime={slot.startsAt}>{slotTime(slot)}</time>
      </label>)}</div></section>
      })}
    </fieldset>
    : <p role="status">{t("No available slots for this date.")}</p>}</Resource></div>
}

export function AppointmentsPage({ directory, service, examinations, demo, canCheckIn, refreshVersion = 0, reportRefresh }: {
  directory?: DirectoryServices
  service: AppointmentService | null; examinations: ExaminationService | null; demo: boolean; canCheckIn: boolean
  refreshVersion?: number; reportRefresh?: RefreshReport
}) {
  return <WorkflowPage title={t("Appointments")} description={t(canCheckIn ? 'Book, cancel, reschedule or check in a patient.' : 'Book, cancel or reschedule appointments.')} demo={demo}>
    {!demo && directory && service && <Comparison directory={directory} service={service} version={refreshVersion}/>}
    {service ? <AppointmentWorkflow service={service} examinations={canCheckIn ? examinations : null} demo={demo} canCheckIn={canCheckIn}
      refreshVersion={refreshVersion} reportRefresh={reportRefresh} />
      : <Alert>{t("The appointment service is unavailable for this sign-in.")}</Alert>}
  </WorkflowPage>
}

export function AppointmentRowActions({ status, busy, onCancel, onReschedule, onCheckIn, checkInUnavailable }: {
  status: AppointmentStatus; busy: boolean; onCancel: () => void; onReschedule: () => void; onCheckIn?: () => void
  checkInUnavailable?: boolean
}) {
  return <div className="admin-actions">{status === 'SCHEDULED' ? <>
    <Button variant="danger" disabled={busy} onClick={onCancel}>{t("Cancel")}</Button>
    <Button variant="secondary" disabled={busy} onClick={onReschedule}>{t("Reschedule")}</Button>
    {onCheckIn && <Button variant="secondary" disabled={busy} onClick={onCheckIn}>{t("Check in")}</Button>}
    {checkInUnavailable && <Button variant="secondary" disabled>{t("Check in")}</Button>}
  </> : <span className="muted">—</span>}</div>
}

function AppointmentWorkflow({ service, examinations, demo, canCheckIn, refreshVersion, reportRefresh }: {
  service: AppointmentService; examinations: ExaminationService | null; demo: boolean; canCheckIn: boolean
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
  const schedule = useResource(clinician && isDateOnly(date) ? loadSchedule : null, version)
  const slots = useAvailableSlots(service, clinician, date, version)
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
    void action.run(async signal => {
      await verifySlot(service, clinician, date, bookable, signal)
      return service.book(patient.id, clinician, bookable, signal)
    }, result => {
      refresh()
      return prefix + t('Appointment booked for') + ' ' + patient.name + ' ' + t('on') + ' ' + formatHospitalDate(result.startsAt) + ' ' + t('at') + ' ' + slotTime(result) + '.'
    }, refreshOnConflict)
  }

  return <>
    <Card>
      <h2>{t("Doctor and date")}</h2>
      <div className="admin-filters">
        <Resource resource={departments} loading="Loading departments…">{rows => rows.length ?
          <SelectField label={t("Department")} value={department} disabled={action.busy} onChange={event => {
            setDepartment(event.target.value); setClinician(''); resetSelection()
          }}><option value="">{t("Select a department")}</option>{rows.map(row => <option key={row.id} value={row.name}>{departmentSymbol(row.name)} {row.name}</option>)}</SelectField>
          : <p role="status">{t("No active departments are available.")}</p>}</Resource>
        <Resource resource={doctors} loading="Loading doctors…">{rows => rows.length ?
          <SelectField label={t("Doctor")} value={clinician} disabled={action.busy} onChange={event => {
            setClinician(event.target.value); resetSelection()
          }}><option value="">{t("Select a doctor")}</option>{rows.map(row => <option key={row.id} value={row.id}>{row.displayName}</option>)}</SelectField>
          : <p role="status">{t("No doctors are available in this department.")}</p>}</Resource>
        <DateField unavailableDates={slots.unavailableDates} label={t("Appointment date · Türkiye Time (UTC+03:00)")} value={date} today={today} disabled={action.busy}
          error={t(date && !isDateOnly(date) ? 'Enter a valid appointment date.' : undefined)}
          onValueChange={value => { setDate(value); resetSelection() }} />
      </div>
    </Card>
    <Card>
      <h2>{t("Book an appointment")}</h2>
      <PatientPicker service={service} disabled={action.busy} selected={patient} onSelect={setPatient} />
      <form className="admin-filters" onSubmit={book}>
        {date && date < today && <p className="muted">{t("Choose today or a future date to book an appointment.")}</p>}
        <SlotPicker slots={slots} selected={bookable ?? null} onChange={setSlot} disabled={action.busy} />
        <div className="admin-actions"><Button type="submit" loading={action.busy} disabled={action.busy || !patient || !bookable || !clinician}>{t("Book appointment")}</Button></div>
      </form>
    </Card>
    <Card>
      <h2 id="appointments-table">{t("Appointments for selected doctor")}</h2>
      {canCheckIn && !examinations && <p className="muted">{t("Check-in is unavailable in this release.")}</p>}
      {!clinician || !isDateOnly(date) ? <p className="muted">{t("Select a doctor and date to view appointments.")}</p>
        : <Resource resource={schedule} loading="Loading appointments…">{rows => rows.length
          ? <DailyTimeline rows={rows} labelledBy="appointments-table" actions={row =>
              <AppointmentRowActions status={row.status} busy={action.busy} checkInUnavailable={canCheckIn && !examinations && date === today}
                onCancel={() => {
                  confirm({ title: 'Cancel appointment?', description: t('Cancel the appointment for') + ' ' + row.patientName + ' ' + t('at') + ' ' + slotTime(row) + '.',
                    action: 'Cancel appointment', danger: true }, () => void action.run(signal => service.cancel(row.id, signal), () => {
                    setMove(null); refresh(); return prefix + t('Appointment cancelled for') + ' ' + row.patientName + '.'
                  }, refreshOnConflict))
                }}
                onReschedule={() => {
                  setMove(row); setTargetDate(date >= today ? date : today); setTargetSlot(null); action.clear()
                }}
                onCheckIn={demo && examinations && date === today ? () => {
                  void action.run(() => examinations.checkIn(row.id), () => { refresh(); return 'Demo: Patient checked in and marked Waiting.' }, refreshOnConflict)
                } : undefined} />} /> : <p role="status">{t("No appointments match this doctor and date.")}</p>}</Resource>}
    </Card>
    {move && <Card><h2>{t("Reschedule appointment")}</h2>
      <p>{move.patientName} · {move.clinicianName} {t("· Current appointment")} {formatHospitalDate(move.startsAt)} {t("at")} {slotTime(move)}</p>
      <form className="admin-filters" onSubmit={event => {
        event.preventDefault()
        if (!reschedulable) return
        void action.run(async signal => {
          await verifySlot(service, move.clinicianId, targetDate, reschedulable, signal)
          return service.move(move.id, reschedulable, signal)
        }, result => {
          setMove(null); refresh()
          return prefix + t('Appointment moved from') + ' ' + formatHospitalDate(move.startsAt) + ' ' + t('at') + ' ' + slotTime(move)
            + ' ' + t('to') + ' ' + formatHospitalDate(result.startsAt) + ' ' + t('at') + ' ' + slotTime(result) + '.'
        }, refreshOnConflict)
      }}>
        <DateField unavailableDates={moveSlots.unavailableDates} label={t("New appointment date")} min={today} today={today} value={targetDate} disabled={action.busy}
          error={t(targetDate && !isDateOnly(targetDate) ? 'Enter a valid appointment date.' : undefined)}
          onValueChange={value => { setTargetDate(value); setTargetSlot(null) }} />
        <SlotPicker slots={moveSlots} selected={reschedulable ?? null} onChange={setTargetSlot} disabled={action.busy} />
        <div className="admin-actions"><Button type="submit" disabled={action.busy || !reschedulable}>{t("Save new time")}</Button>
          <Button variant="secondary" disabled={action.busy} onClick={() => setMove(null)}>{t("Close rescheduling")}</Button></div>
      </form>
    </Card>}
  </>
}
