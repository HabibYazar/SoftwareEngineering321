import { t } from '../../i18n'
import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { pooled } from '../../analytics/operations'
import { hospitalDate } from '../../appointments/model'
import { DateField } from '../../components/DateField'
import { adjacentCalendarDate, formatDateOnly } from '../../components/dateOnly'
import { splitDoctor } from './doctorName'
import { TeamWeek } from './TeamWeek'
import { WeekGrid } from './WeekGrid'
import { useReportRefresh, type RefreshReport } from '../../components/refreshFeedback'
import { useResource } from '../../components/useResource'
import { Alert, Button, Card } from '../../components/ui'
import { workingHoursError, type WorkingHours, type WorkingHoursService } from '../../sprintWorkflows/model'
import { useUnsavedPatientForm } from '../../patients/useUnsavedPatientForm'
import { Resource, useAction, WorkflowPage } from '../../sprintWorkflows/ui'
import { previewWeeklyHours } from './weeklyPreview'


type HoursPageProps = { demo: boolean; refreshVersion?: number; reportRefresh?: RefreshReport; onDirtyChange?: (dirty: boolean) => void }
type Drafts = Record<string, WorkingHours[]>
const ignoreDirtyChange = () => {}

export function WorkingHoursPage({ service, ...props }: HoursPageProps & { service: WorkingHoursService | null }) {
  return <WorkflowPage title={t("Doctor working hours")} description={t("Set the weekly hours used to offer appointment slots.") + " · " + t("Türkiye Time (UTC+03:00)")} demo={props.demo}>
    {service ? <DoctorHours service={service} {...props} /> : <Alert>{t("Working-hours administration is unavailable in this release. Booking uses the backend’s seeded schedules.")}</Alert>}
  </WorkflowPage>
}

function DoctorHours({ service, demo, refreshVersion = 0, reportRefresh, onDirtyChange = ignoreDirtyChange }: HoursPageProps & { service: WorkingHoursService }) {
  const [clinician, setClinician] = useState('')
  const [saving, setSaving] = useState(false)
  const [drafts, setDrafts] = useState<Drafts>({})
  const [saved, setSaved] = useState<Drafts>({})
  const unsaved = Object.keys(drafts)
  const dirty = unsaved.length > 0
  useUnsavedPatientForm(dirty, onDirtyChange)
  const getDoctors = useCallback((signal: AbortSignal) => service.doctors(signal), [service])
  const doctors = useResource(getDoctors, refreshVersion)
  const people = doctors.lastSuccess?.data
  const loadTeam = useCallback(async (signal: AbortSignal) => {
    const rows = await pooled(people!, async doctor => [doctor.id, await service.list(doctor.id, signal)] as const)
    // Fresh server data replaces what this page remembered from earlier saves.
    if (!signal.aborted) setSaved({})
    return new Map(rows)
  }, [service, people])
  const team = useResource(people?.length ? loadTeam : null)
  const load = useCallback((signal: AbortSignal) => service.list(clinician, signal), [service, clinician])
  const hours = useResource(clinician ? load : null, refreshVersion)
  const states = [doctors.state.status, hours.state.status, team.state.status]
  useReportRefresh(reportRefresh, refreshVersion, saving || dirty || states.includes('loading') ? 'loading' : states.includes('error') ? 'error' : 'success', demo)

  const first = people?.[0]?.id
  useEffect(() => { if (!clinician && first) setClinician(first) }, [first, clinician])
  const name = people?.find(row => row.id === clinician)?.name ?? ''
  return <Resource resource={doctors} loading="Loading doctors…">{list => !list.length ? <p role="status">{t('No doctors are available.')}</p>
    : <div className="hours-layout">
      <Card>{team.state.status === 'error' && <p className="dash-note" role="alert">{t('The team overview could not be loaded.')}
        {' '}<button type="button" onClick={team.retry}>{t('Retry')}</button></p>}
        <TeamWeek selected={clinician} unsaved={unsaved} disabled={saving} onSelect={setClinician} team={list.map(row => ({
          id: row.id, ...splitDoctor(row.name), ranges: drafts[row.id] ?? saved[row.id] ?? team.lastSuccess?.data.get(row.id) }))} /></Card>
      <Card><div className="hours-who"><h2>{splitDoctor(name).name} <small>{splitDoctor(name).department}</small></h2>
        {([-1, 1] as const).map(step => {
          const next = list[list.findIndex(row => row.id === clinician) + step]
          const label = t(step < 0 ? 'Previous doctor' : 'Next doctor')
          return <button type="button" key={step} aria-label={label} title={next ? label + ' · ' + splitDoctor(next.name).name : label}
            disabled={saving || !next} onClick={() => setClinician(next.id)}>{step < 0 ? '‹' : '›'}</button>
        })}</div>
        <Resource resource={hours} loading="Loading working hours…">{ranges =>
          <HoursEditor key={clinician} initial={ranges} demo={demo} draft={drafts[clinician]} update={value => setDrafts(previous => {
            const next = { ...previous }
            if (value) next[clinician] = value
            else delete next[clinician]
            return next
          })} save={async (next, signal) => {
            setSaving(true)
            try { await service.save(clinician, next, signal); setSaved(rows => ({ ...rows, [clinician]: next })) }
            finally { setSaving(false) }
          }} />}</Resource></Card>
    </div>}</Resource>
}

function HoursEditor({ initial, save, demo, draft, update }: {
  initial: WorkingHours[]; save: (ranges: WorkingHours[], signal: AbortSignal) => Promise<void>; demo: boolean
  draft?: WorkingHours[]; update: (value?: WorkingHours[]) => void
}) {
  const [saved, setSaved] = useState(initial)
  const ranges = draft ?? saved
  const [error, setError] = useState('')
  const action = useAction()
  const today = hospitalDate()
  const [from, setFrom] = useState(today)
  const [to, setTo] = useState(() => adjacentCalendarDate(today, 6) ?? today)
  const preview = previewWeeklyHours(ranges, from, to)
  function submit(event: FormEvent) {
    event.preventDefault()
    const problem = workingHoursError(ranges)
    setError(problem)
    if (problem) return
    void action.run(signal => save(ranges, signal), () => {
      setSaved(ranges); update()
      return (demo ? 'Demo: ' : '') + 'Working hours saved and applied to appointment availability.'
    })
  }

  return <form className="hours-form" onSubmit={submit} noValidate>
    <WeekGrid ranges={ranges} update={value => { update(value); setError(''); action.clear() }} disabled={action.busy} />
    {error && <Alert tone="error">{t(error)}</Alert>}
    <div className="admin-actions">
      <Button type="submit" disabled={action.busy || ranges === saved || !!workingHoursError(ranges)} loading={action.busy}>{t("Save working hours")}</Button>
      <Button variant="tertiary" disabled={action.busy || ranges === saved} onClick={() => { update(); setError(''); action.clear() }}>{t("Discard changes")}</Button>
      <details><summary>{t("Date-range preview")}</summary>
        <p className="muted">{t("Preview up to 42 days using the weekly pattern. Saving updates the weekly pattern for every week.")}</p>
        <div className="admin-filters">
          <DateField label={t("Preview from")} value={from} today={today} onValueChange={setFrom} />
          <DateField label={t("Preview through")} value={to} today={today} onValueChange={setTo} />
        </div>
        {preview ? <ul className="weekly-hours">{preview.map(item => <li key={item.date}><strong>{t(item.day)}</strong>
          <time dateTime={item.date}>{formatDateOnly(item.date)}</time>
          {item.ranges.length ? item.ranges.map((range, index) => <span key={index}>{range.start}–{range.end}</span>) : <span className="muted">{t("No hours")}</span>}
        </li>)}</ul> : <Alert>{t("Choose an ordered date range of 42 days or fewer.")}</Alert>}
      </details>
    </div>
  </form>
}
