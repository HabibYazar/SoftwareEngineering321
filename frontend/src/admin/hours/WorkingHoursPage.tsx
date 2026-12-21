import { t } from '../../i18n'
import { useCallback, useState, type FormEvent } from 'react'
import { hospitalDate } from '../../appointments/model'
import { DateField } from '../../components/DateField'
import { adjacentCalendarDate, formatDateOnly } from '../../components/dateOnly'
import { useFeedback } from '../../components/FeedbackProvider'
import { useReportRefresh, type RefreshReport } from '../../components/refreshFeedback'
import { useResource } from '../../components/useResource'
import { Alert, Button, Card, TextField } from '../../components/ui'
import { workingDays, workingHoursError, type WorkingHours, type WorkingHoursService } from '../../sprintWorkflows/model'
import { useUnsavedPatientForm } from '../../patients/useUnsavedPatientForm'
import { Resource, SelectField, useAction, WorkflowPage } from '../../sprintWorkflows/ui'
import { previewWeeklyHours } from './weeklyPreview'

const blank: WorkingHours = { day: 'Monday', start: '09:00', end: '17:00' }

type HoursPageProps = { demo: boolean; refreshVersion?: number; reportRefresh?: RefreshReport; onDirtyChange?: (dirty: boolean) => void }
const ignoreDirtyChange = () => {}

export function WorkingHoursPage({ service, ...props }: HoursPageProps & { service: WorkingHoursService | null }) {
  return <WorkflowPage title={t("Doctor working hours")} description={t("Set the weekly hours used to offer appointment slots.") + " · " + t("Türkiye Time (UTC+03:00)")} demo={props.demo}>
    {service ? <DoctorHours service={service} {...props} /> : <Alert>{t("Working-hours administration is unavailable in this release. Booking uses the backend’s seeded schedules.")}</Alert>}
  </WorkflowPage>
}

import { matchesName } from '../../staff/filtering'

function DoctorHours({ service, demo, refreshVersion = 0, reportRefresh, onDirtyChange = ignoreDirtyChange }: HoursPageProps & { service: WorkingHoursService }) {
  const [query, setQuery] = useState('')
  const [clinician, setClinician] = useState('')
  const [saving, setSaving] = useState(false)
  const [dirty, setDirty] = useState(false)
  const today = hospitalDate()
  const [from, setFrom] = useState(today)
  const [to, setTo] = useState(() => adjacentCalendarDate(today, 6) ?? today)
  const { confirm } = useFeedback()
  const reportDirty = useCallback((value: boolean) => { setDirty(value); onDirtyChange(value) }, [onDirtyChange])
  const getDoctors = useCallback((signal: AbortSignal) => service.doctors(signal), [service])
  const doctors = useResource(getDoctors, refreshVersion)
  const load = useCallback((signal: AbortSignal) => service.list(clinician, signal), [service, clinician])
  const hours = useResource(clinician ? load : null, refreshVersion)
  useReportRefresh(reportRefresh, refreshVersion, saving || dirty || doctors.state.status === 'loading' || hours.state.status === 'loading' ? 'loading'
    : doctors.state.status === 'error' || hours.state.status === 'error' ? 'error' : 'success', demo)

  return <Card className="sprint-stack"><h2>{t("Weekly schedule")}</h2>
    <Resource resource={doctors} loading="Loading doctors…">{list => list.length
      ? <details open={!clinician} className="hours-day"><summary>{list.find(row => row.id === clinician)?.name ?? t('Choose a doctor')} · {list.length} {t("doctors")}</summary>
        <label className="field">{t("Find by name")}<input type="search" className="text-field" value={query} onChange={e => setQuery(e.target.value)} /></label>
        <SelectField label={t("Doctor")} value={clinician} disabled={saving} onChange={event => {
        const next = event.target.value
        const change = () => setClinician(next)
        if (dirty) confirm({ title: 'Change doctor?', description: 'Unsaved weekly hours will be discarded.', action: 'Change doctor', danger: true }, change)
        else change()
      }}>
        <option value="">{t("Select a doctor")}</option>{list.filter(row => row.id === clinician || matchesName(row.name, query)).map(row => <option key={row.id} value={row.id}>{row.name}</option>)}
      </SelectField>
        {!clinician && <div className="doctor-roster">{list.filter(row => matchesName(row.name, query)).map(row =>
          <Button key={row.id} variant="secondary" onClick={() => setClinician(row.id)}>{row.name}</Button>)}</div>}
      </details> : <p role="status">{t("No doctors are available.")}</p>}</Resource>
    <Resource resource={hours} loading="Loading working hours…">{ranges =>
      <HoursEditor key={clinician} initial={ranges} demo={demo} onDirtyChange={reportDirty}
        from={from} to={to} onFromChange={setFrom} onToChange={setTo} save={async (next, signal) => {
        setSaving(true)
        try { await service.save(clinician, next, signal) }
        finally { setSaving(false) }
      }} />}</Resource>
  </Card>
}

function HoursEditor({ initial, save, demo, onDirtyChange, from, to, onFromChange, onToChange }: {
  initial: WorkingHours[]; save: (ranges: WorkingHours[], signal: AbortSignal) => Promise<void>; demo: boolean
  onDirtyChange: (dirty: boolean) => void
  from: string; to: string; onFromChange: (value: string) => void; onToChange: (value: string) => void
}) {
  const [ranges, setRanges] = useState(initial)
  const [saved, setSaved] = useState(initial)
  const [error, setError] = useState('')
  const action = useAction()
  const today = hospitalDate()
  const preview = previewWeeklyHours(ranges, from, to)
  useUnsavedPatientForm(ranges !== saved, onDirtyChange)

  function change(index: number, update: Partial<WorkingHours>) {
    setRanges(previous => previous.map((range, position) => position === index ? { ...range, ...update } : range))
    setError(''); action.clear()
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    const problem = workingHoursError(ranges)
    setError(problem)
    if (problem) return
    void action.run(signal => save(ranges, signal), () => {
      setSaved(ranges)
      return (demo ? 'Demo: ' : '') + 'Working hours saved and applied to appointment availability.'
    })
  }

  return <form className="sprint-stack" onSubmit={submit} noValidate>
    <details><summary>{t("View saved schedule")}</summary>
      {saved.length > 0 ? <ul>{[...saved].sort((a, b) => workingDays.indexOf(a.day) - workingDays.indexOf(b.day) || a.start.localeCompare(b.start))
        .map(range => <li key={range.day + range.start}>{t(range.day)} · {range.start}–{range.end}</li>)}</ul>
        : <p>{t("No hours saved. This doctor has no bookable")} {demo ? 'demo slots' : 'slots'}.</p>}
    </details>
    <section className="sprint-stack" aria-labelledby="weekly-preview-title">
      <h3 id="weekly-preview-title">{t("Weekly calendar")} {ranges !== saved && <small className="muted">{t("Unsaved")}</small>}</h3>
      <ol className="weekly-hours">{workingDays.map(day => <li key={day}><strong>{t(day)}</strong>
        {ranges.filter(range => range.day === day).length ? ranges.filter(range => range.day === day).map((range, index) =>
          <span key={index}>{range.start}–{range.end}</span>) : <span className="muted">{t("No hours")}</span>}
      </li>)}</ol>
    </section>
    {workingDays.map(day => <details key={day} className="hours-day">
      <summary>{t(day)} <span>{ranges.filter(range => range.day === day).length} {t("time ranges")}</span></summary>
      <div className="assignment-grid">{ranges.map((range, index) => range.day === day && <fieldset key={index} className="sprint-stack" disabled={action.busy}>
      <legend>{t("Time range")} {index + 1}</legend>
      <TextField label={t("Start time")} type="time" step={900} required value={range.start} onChange={event => change(index, { start: event.target.value })} />
      <TextField label={t("End time")} type="time" step={900} required value={range.end} onChange={event => change(index, { end: event.target.value })} />
      <Button variant="secondary" onClick={() => {
        setRanges(ranges.filter((_, position) => index !== position)); setError(''); action.clear()
      }}>{t("Remove time range")}</Button>
      </fieldset>)}</div>
      <Button variant="secondary" disabled={action.busy} onClick={() => {
        setRanges(previous => [...previous, { ...blank, day }]); setError(''); action.clear()
      }}>{t("Add time range for")} {t(day)}</Button>
    </details>)}
    <details className="hours-day"><summary>{t("Date-range preview")}</summary>
      <p className="muted">{t("Preview up to 42 days using the weekly pattern. Saving updates the weekly pattern for every week.")}</p>
      <div className="admin-filters">
        <DateField label={t("Preview from")} value={from} today={today} onValueChange={onFromChange} />
        <DateField label={t("Preview through")} value={to} today={today} onValueChange={onToChange} />
      </div>
      {preview ? <ul className="weekly-hours">{preview.map(item => <li key={item.date}><strong>{t(item.day)}</strong>
        <time dateTime={item.date}>{formatDateOnly(item.date)}</time>
        {item.ranges.length ? item.ranges.map((range, index) => <span key={index}>{range.start}–{range.end}</span>) : <span className="muted">{t("No hours")}</span>}
      </li>)}</ul> : <Alert>{t("Choose an ordered date range of 42 days or fewer.")}</Alert>}
    </details>
    {error && <Alert tone="error">{t(error)}</Alert>}
    <div className="admin-actions">
      <Button type="submit" disabled={action.busy || ranges === saved} loading={action.busy}>{t("Save working hours")}</Button>
      <Button variant="tertiary" disabled={action.busy || ranges === saved} onClick={() => { setRanges(saved); setError(''); action.clear() }}>{t("Discard changes")}</Button>
    </div>
  </form>
}
