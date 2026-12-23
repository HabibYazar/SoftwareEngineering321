import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { hospitalDate } from '../../appointments/model'
import { DateField } from '../../components/DateField'
import { adjacentCalendarDate, formatDateOnly } from '../../components/dateOnly'
import { Dialog } from '../../components/Dialog'
import { useFeedback } from '../../components/FeedbackProvider'
import type { RegisterHeaderRefresh } from '../../components/refresh'
import { useHeaderRefresh, useRefreshableResource } from '../../components/refreshFeedback'
import { useResource } from '../../components/useResource'
import { Alert, Button, Card, CloseButton } from '../../components/ui'
import { workingDays, type WorkingHours, type WorkingHoursService } from '../../sprintWorkflows/model'
import { useUnsavedPatientForm } from '../../patients/useUnsavedPatientForm'
import { Resource, SelectField, useAction } from '../../sprintWorkflows/ui'
import { calendarDays, changeSummary, closeStep, discardDraft, draftProblem, editDraft, hoursOn, hoursText, isChanged, startDraft, timeProblem, totalMinutes,
  undoDraft, type HoursSource, type PendingTimes } from './hoursDraft'
import { HoursCalendar, type LiveHours } from './HoursCalendar'
import { TimeFields } from './TimeFields'
import { freeRange } from './weekEdit'
import { previewWeeklyHours } from './weeklyPreview'
import './hoursCalendar.css'

const ignoreDirtyChange = () => {}

// Haftalık şablon randevu saatlerini belirler; vardiya planı ayrı bir kayıttır.
export function WeeklyScheduleEditor({ service, demo, registerHeader, onDirtyChange = ignoreDirtyChange }: {
  service: WorkingHoursService; demo: boolean; registerHeader?: RegisterHeaderRefresh; onDirtyChange?: (dirty: boolean) => void
}) {
  const [clinician, setClinician] = useState('')
  const [saving, setSaving] = useState(false)
  const [dirty, setDirty] = useState(false)
  const today = hospitalDate()
  const [from, setFrom] = useState(today)
  const [to, setTo] = useState(() => adjacentCalendarDate(today, 6) ?? today)
  const { confirm } = useFeedback()
  const reportDirty = useCallback((value: boolean) => { setDirty(value); onDirtyChange(value) }, [onDirtyChange])
  const getDoctors = useCallback((signal: AbortSignal) => service.doctors(signal), [service])
  const doctors = useResource(getDoctors)
  const load = useCallback((signal: AbortSignal) => service.list(clinician, signal), [service, clinician])
  const hours = useRefreshableResource(clinician ? load : null, 'Weekly schedule', demo, 0, [doctors])
  // Yenileme başarısız olursa taslak ekranda kalır; yalnızca yeni gelen kayıt taslağın yerini alır.
  useHeaderRefresh(registerHeader, () => {
    if (dirty) confirm({ title: 'Reload the saved schedule?', description: 'Unsaved weekly hours will be replaced by the hours saved on the server.',
      action: 'Discard and refresh', danger: true }, () => { hours.refresh() })
    else hours.refresh()
  }, hours.loading || saving, hours.refreshing)

  return <Card className="sprint-stack"><div className="hours-intro"><h2>Weekly Schedule</h2>
    <p className="muted">These hours open appointment slots. Duty shifts are planned on the Physician Shifts page.</p></div>
    <Resource resource={{ ...doctors, state: doctors.lastSuccess ?? doctors.state }} loading="Loading doctors…">{list => list.length
      ? <SelectField label="Doctor" value={clinician} disabled={saving || hours.refreshing} onChange={event => {
        const next = event.target.value
        const change = () => setClinician(next)
        if (dirty) confirm({ title: 'Change doctor?', description: 'Unsaved weekly hours will be discarded.', action: 'Change doctor', danger: true }, change)
        else change()
      }}>
        <option value="">Select a doctor</option>{list.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}
      </SelectField> : <p role="status">No doctors are available.</p>}</Resource>
    <Resource resource={hours.display} loading="Loading working hours…">{ranges =>
      <HoursEditor key={clinician} initial={ranges} demo={demo} locked={hours.refreshing} onDirtyChange={reportDirty}
        from={from} to={to} onFromChange={setFrom} onToChange={setTo} save={async (next, signal) => {
        setSaving(true)
        try { await service.save(clinician, next, signal) }
        finally { setSaving(false) }
      }} />}</Resource>
  </Card>
}

export function HoursEditor({ initial, save, demo, locked, onDirtyChange, from, to, onFromChange, onToChange }: {
  initial: WorkingHours[]; save: (ranges: WorkingHours[], signal: AbortSignal) => Promise<void>; demo: boolean; locked?: boolean
  onDirtyChange: (dirty: boolean) => void
  from: string; to: string; onFromChange: (value: string) => void; onToChange: (value: string) => void
}) {
  const [loaded, setLoaded] = useState(initial)
  const [draft, setDraft] = useState(() => startDraft(initial))
  const [pending, setPending] = useState<PendingTimes>({})
  const [live, setLive] = useState<LiveHours>()
  const [openDay, setOpenDay] = useState<WorkingHours['day'] | null>(null)
  const [reviewing, setReviewing] = useState(false)
  const dayPanel = useRef<HTMLElement>(null)
  const action = useAction()
  const today = hospitalDate()
  if (loaded !== initial) { setLoaded(initial); setDraft(startDraft(initial)); setPending({}); setLive(undefined) }

  // Sürükleme bırakılmadan da kartlar, saat alanları, toplamlar ve önizleme aynı saatleri gösterir.
  const shown = live?.ranges ?? draft.ranges
  const busy = action.busy || Boolean(locked)
  const changed = isChanged(draft)
  const problem = draftProblem(draft.ranges, pending)
  const summary = changeSummary(draft)
  const blocked = busy || !changed || Boolean(problem)
  const preview = previewWeeklyHours(shown, from, to)
  useUnsavedPatientForm(changed || Object.keys(pending).length > 0, onDirtyChange)
  useEffect(() => {
    if (!openDay) return
    dayPanel.current?.focus({ preventScroll: true })
    dayPanel.current?.scrollIntoView({ block: 'nearest' })
  }, [openDay])

  function commit(next: WorkingHours[], source: HoursSource, key?: string) {
    setDraft(current => editDraft(current, next, source, key)); setPending({}); action.clear()
  }
  function editTimes(index: number, field: string, next: { start: string; end: string }, source: HoursSource) {
    const { [index]: _, ...rest } = pending
    action.clear()
    if (timeProblem(next)) { setPending({ ...rest, [index]: next }); return }
    setPending(rest)
    setDraft(current => editDraft(current, current.ranges.map((range, position) => position === index ? { ...range, ...next } : range), source, [source, index, field].join('-')))
  }
  const timeFields = (index: number, source: HoursSource) => shown[index] && <TimeFields value={shown[index]} pending={live ? undefined : pending[index]}
    onChange={(field, next) => editTimes(index, field, next, source)} onDone={() => setDraft(closeStep)} />
  function reset(change: (current: typeof draft) => typeof draft) { setDraft(change); setPending({}); action.clear() }

  function store() {
    setReviewing(false)
    if (blocked) return
    const { ranges } = draft
    void action.run(signal => save(ranges, signal), () => {
      setDraft(startDraft(ranges))
      return (demo ? 'Demo: ' : '') + 'Working hours saved and applied to appointment availability.'
    })
  }
  // Saat alanlarından kaydederken takvimde kalmış bir sürükleme sessizce kaydedilmez.
  function submit(event: FormEvent) {
    event.preventDefault()
    if (blocked) return
    if (calendarDays(draft).length) setReviewing(true)
    else store()
  }

  const discard = <Button variant="tertiary" disabled={busy || (!changed && !Object.keys(pending).length)} onClick={() => reset(discardDraft)}>Discard changes</Button>
  return <div className="sprint-stack">
    <details><summary>Saved schedule</summary>
      {draft.saved.length > 0 ? <ul>{workingDays.flatMap(day => hoursOn(draft.saved, day))
        .map(range => <li key={range.day + range.start}>{range.day} · {range.start}–{range.end}</li>)}</ul>
        : <p>No hours saved. This doctor has no bookable {demo ? 'demo slots' : 'slots'}.</p>}
    </details>
    <form className="sprint-stack" onSubmit={submit} noValidate>
      <section className="sprint-stack" aria-labelledby="weekly-preview-title">
        <h3 id="weekly-preview-title">Weekly Calendar {changed && <span className="state-label hours-unsaved">Unsaved</span>}</h3>
        <ol className="weekly-hours">{workingDays.map(day => {
          const own = hoursOn(shown, day)
          return <li key={day} className="hours-card" data-changed={summary.some(item => item.day === day) || undefined}>
            <button type="button" aria-expanded={openDay === day} aria-controls="hours-day-editor" onClick={() => setOpenDay(openDay === day ? null : day)}>
              <strong>{day}</strong>
              {own.length ? own.map((range, index) => <span key={index}>{range.start}–{range.end}</span>) : <span className="muted">No hours</span>}
              {own.length > 0 && <small className="muted">{hoursText(totalMinutes(own))}</small>}
            </button></li>
        })}</ol>
      </section>
      <div id="hours-day-editor">{openDay ? <section ref={dayPanel} tabIndex={-1} className="hours-day hours-day-editor" aria-labelledby="hours-day-title">
        <div className="hours-day-heading"><h3 id="hours-day-title">{openDay} hours</h3>
          <CloseButton label={'Close ' + openDay + ' hours'} onClick={() => setOpenDay(null)} /></div>
        {!shown.some(range => range.day === openDay) && <p className="muted">No hours on {openDay}.</p>}
        <div className="assignment-grid">{shown.map((range, index) => ({ range, index })).filter(item => item.range.day === openDay).map(({ index }, position) =>
          <fieldset key={index} className="sprint-stack" disabled={busy}>
            <legend>Time range {position + 1}</legend>
            {timeFields(index, 'manual')}
            <Button variant="secondary" onClick={() => commit(draft.ranges.filter((_, other) => other !== index), 'manual')}>Remove time range</Button>
          </fieldset>)}</div>
        <Button variant="secondary" disabled={busy || !freeRange(draft.ranges, openDay)} onClick={() => commit([...draft.ranges, freeRange(draft.ranges, openDay)!], 'manual')}>
          Add time range for {openDay}</Button>
      </section> : <p className="muted">Select a day to edit its hours. Changes appear in the calendar below at once and are stored only when you save.</p>}</div>
      <div className="admin-actions">
        <Button type="submit" variant="secondary" disabled={blocked} loading={action.busy}>Save manual changes</Button>
        {discard}
      </div>
    </form>
    <section className="hours-calendar" aria-labelledby="hours-calendar-title">
      <h3 id="hours-calendar-title">Interactive Calendar</h3>
      <HoursCalendar ranges={draft.ranges} live={live} onLive={setLive} onCommit={(next, key) => commit(next, 'calendar', key)}
        onUndo={() => reset(undoDraft)} canUndo={draft.steps.length > 0} disabled={busy} timeFields={index => timeFields(index, 'calendar')}
        actions={<>
          {problem && !live && <Alert tone="error">{problem}</Alert>}
          <div className="admin-actions">
            <Button disabled={blocked} loading={action.busy} onClick={store}>Save working hours</Button>
            <span className="muted" role="status">{changed ? 'Unsaved: ' + summary.map(item => item.day).join(', ') : 'No unsaved changes'}</span>
          </div>
        </>} />
    </section>
    <details className="hours-day"><summary>Date Range Preview</summary>
      <p className="muted">Preview up to 42 days using the weekly pattern. Saving updates the weekly pattern for every week.</p>
      <div className="admin-filters">
        <DateField label="Preview from" value={from} today={today} onValueChange={onFromChange} />
        <DateField label="Preview through" value={to} today={today} onValueChange={onToChange} />
      </div>
      {preview ? <ul className="weekly-hours">{preview.map(item => <li key={item.date}><strong>{item.day}</strong>
        <time dateTime={item.date}>{formatDateOnly(item.date)}</time>
        {item.ranges.length ? item.ranges.map((range, index) => <span key={index}>{range.start}–{range.end}</span>) : <span className="muted">No hours</span>}
      </li>)}</ul> : <Alert>Choose an ordered date range of 42 days or fewer.</Alert>}
    </details>
    {reviewing && <Dialog title="Save calendar changes too?" description="The whole week is saved together, and it includes changes made in the interactive calendar."
      onClose={() => setReviewing(false)}>
      <ul className="hours-review">{summary.map(item => <li key={item.day}><strong>{item.day}</strong>
        <span><del>{item.before}</del> <ins>{item.after}</ins></span>
        {item.calendar && <span className="state-label">Changed in the calendar</span>}</li>)}</ul>
      <div className="dialog-actions"><Button variant="secondary" onClick={() => setReviewing(false)}>Keep editing</Button>
        <Button onClick={store}>Save all changes</Button></div>
    </Dialog>}
  </div>
}
