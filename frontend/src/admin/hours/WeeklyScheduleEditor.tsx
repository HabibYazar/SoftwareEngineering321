import { t } from '../../i18n/language'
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
import { WorkflowError } from '../../sprintWorkflows/http'
import { Resource, SelectField, useAction } from '../../sprintWorkflows/ui'
import { calendarDays, changeSummary, closeStep, discardDraft, draftProblem, editDraft, hoursOn, hoursText, isChanged, rebaseDraft, startDraft, timeProblem, totalMinutes,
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
  const hours = useRefreshableResource(clinician ? load : null, t('Weekly schedule'), demo, 0, [doctors])
  // Yenileme başarısız olursa taslak ekranda kalır; yalnızca yeni gelen kayıt taslağın yerini alır.
  useHeaderRefresh(registerHeader, () => {
    if (dirty) confirm({ title: t('Reload the saved schedule?'), description: t('Unsaved weekly hours will be replaced by the hours saved on the server.'),
      action: t('Discard and refresh'), danger: true }, () => { hours.refresh() })
    else hours.refresh()
  }, hours.loading || saving, hours.refreshing)

  return <Card className="sprint-stack"><div className="hours-intro"><h2>{t('Weekly Schedule')}</h2>
    <p className="muted">{t('These hours open appointment slots. Duty shifts are planned on the Physician Shifts page.')}</p></div>
    <Resource resource={{ ...doctors, state: doctors.lastSuccess ?? doctors.state }} loading={t('Loading doctors…')}>{list => list.length
      ? <SelectField label={t('Doctor')} value={clinician} disabled={saving || hours.refreshing} onChange={event => {
        const next = event.target.value
        const change = () => setClinician(next)
        if (dirty) confirm({ title: t('Change doctor?'), description: t('Unsaved weekly hours will be discarded.'), action: t('Change doctor'), danger: true }, change)
        else change()
      }}>
        <option value="">{t('Select a doctor')}</option>{list.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}
      </SelectField> : <p role="status">{t('No doctors are available.')}</p>}</Resource>
    <Resource resource={hours.display} loading={t('Loading working hours…')}>{ranges =>
      <HoursEditor key={clinician} initial={ranges} demo={demo} locked={hours.refreshing} onDirtyChange={reportDirty}
        from={from} to={to} onFromChange={setFrom} onToChange={setTo} reload={load} save={async (next, signal, loaded) => {
        setSaving(true)
        try { await service.save(clinician, next, signal, loaded) }
        finally { setSaving(false) }
      }} />}</Resource>
  </Card>
}

export function HoursEditor({ initial, save, reload, demo, locked, onDirtyChange, from, to, onFromChange, onToChange }: {
  initial: WorkingHours[]; save: (ranges: WorkingHours[], signal: AbortSignal, loaded: WorkingHours[]) => Promise<void>; demo: boolean; locked?: boolean
  reload?: (signal: AbortSignal) => Promise<WorkingHours[]>
  onDirtyChange: (dirty: boolean) => void
  from: string; to: string; onFromChange: (value: string) => void; onToChange: (value: string) => void
}) {
  const [loaded, setLoaded] = useState(initial)
  const [draft, setDraft] = useState(() => startDraft(initial))
  const [pending, setPending] = useState<PendingTimes>({})
  const [live, setLive] = useState<LiveHours>()
  const [openDay, setOpenDay] = useState<WorkingHours['day'] | null>(null)
  const [reviewing, setReviewing] = useState(false)
  const [conflict, setConflict] = useState(false)
  const dayPanel = useRef<HTMLElement>(null)
  const dayEditor = useRef<HTMLDivElement>(null)
  const [heldHeight, setHeldHeight] = useState(0)
  const action = useAction()
  const today = hospitalDate()
  if (loaded !== initial) { setLoaded(initial); setDraft(startDraft(initial)); setPending({}); setLive(undefined); setConflict(false) }

  // Sürükleme bırakılmadan da kartlar, saat alanları, toplamlar ve önizleme aynı saatleri gösterir.
  const shown = live?.ranges ?? draft.ranges
  const busy = action.busy || Boolean(locked)
  const changed = isChanged(draft)
  const problem = draftProblem(draft.ranges, pending)
  const summary = changeSummary(draft)
  const blocked = busy || conflict || !changed || Boolean(problem)
  const preview = previewWeeklyHours(shown, from, to)
  useUnsavedPatientForm(changed || Object.keys(pending).length > 0, onDirtyChange)
  useEffect(() => {
    if (!openDay) return
    dayPanel.current?.focus({ preventScroll: true })
    dayPanel.current?.scrollIntoView({ block: 'nearest' })
  }, [openDay])

  // Panel sürükleme bitene kadar kısalmaz; takvim imlecin altında kalır.
  function showLive(next?: LiveHours) {
    if (next && !live) setHeldHeight(dayEditor.current!.getBoundingClientRect().height)
    setLive(next)
  }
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
    const { ranges, saved } = draft
    void action.run(signal => save(ranges, signal, saved), () => {
      setDraft(startDraft(ranges))
      return (demo ? t('Demo: Working hours saved and applied to appointment availability.') : t('Working hours saved and applied to appointment availability.'))
    }, error => { if (reload && error instanceof WorkflowError && error.code === 'CONCURRENT_UPDATE') setConflict(true) })
  }
  // #192: son kayıt okunmadan yeniden kaydedilemez. Taslak silinmez; hangi değişikliğin kalacağını yönetici seçer.
  function recover(keep: boolean) {
    void action.run(reload!, latest => {
      setDraft(current => keep ? rebaseDraft(current, latest) : startDraft(latest)); setPending({}); setConflict(false)
      return keep ? t('The latest hours are loaded and your changes are applied to them. Review the week, then save.') : t('The latest saved hours are loaded.')
    })
  }
  // Saat alanlarından kaydederken takvimde kalmış bir sürükleme sessizce kaydedilmez.
  function submit(event: FormEvent) {
    event.preventDefault()
    if (blocked) return
    if (calendarDays(draft).length) setReviewing(true)
    else store()
  }

  const discard = <Button variant="tertiary" disabled={busy || (!changed && !Object.keys(pending).length)} onClick={() => reset(discardDraft)}>{t('Discard changes')}</Button>
  return <div className="sprint-stack">
    {conflict && <div className="sprint-stack" role="group" aria-label={t('Working hours changed by someone else')}>
      <Alert tone="warning">{t('Someone else changed these working hours after you opened them. Load the latest hours before saving. Days you changed can be kept; all other days take the latest hours.')}</Alert>
      <div className="admin-actions">
        <Button disabled={busy} loading={action.busy} onClick={() => recover(true)}>{t('Load latest and keep my changes')}</Button>
        <Button variant="secondary" disabled={busy} onClick={() => recover(false)}>{t('Discard mine and load latest')}</Button>
      </div>
    </div>}
    <details><summary>{t('Saved schedule')}</summary>
      {draft.saved.length > 0 ? <ul>{workingDays.flatMap(day => hoursOn(draft.saved, day))
        .map(range => <li key={range.day + range.start}>{t(range.day)} · {range.start}–{range.end}</li>)}</ul>
        : <p>{demo ? t('No hours saved. This doctor has no bookable demo slots.') : t('No hours saved. This doctor has no bookable slots.')}</p>}
    </details>
    <form className="sprint-stack" onSubmit={submit} noValidate>
      <section className="sprint-stack" aria-labelledby="weekly-preview-title">
        <h3 id="weekly-preview-title">{t('Weekly Calendar')} {changed && <span className="state-label hours-unsaved">{t('Unsaved')}</span>}</h3>
        <ol className="weekly-hours">{workingDays.map(day => {
          const own = hoursOn(shown, day)
          return <li key={day} className="hours-card" data-changed={summary.some(item => item.day === day) || undefined}>
            <button type="button" aria-expanded={openDay === day} aria-controls="hours-day-editor" onClick={() => setOpenDay(openDay === day ? null : day)}>
              <strong>{t(day)}</strong>
              {own.length ? own.map((range, index) => <span key={index}>{range.start}–{range.end}</span>) : <span className="muted">{t('No hours')}</span>}
              {own.length > 0 && <small className="muted">{hoursText(totalMinutes(own))}</small>}
            </button></li>
        })}</ol>
      </section>
      <div id="hours-day-editor" ref={dayEditor} style={live ? { minBlockSize: heldHeight } : undefined}>{openDay ? <section ref={dayPanel} tabIndex={-1} className="hours-day hours-day-editor" aria-labelledby="hours-day-title">
        <div className="hours-day-heading"><h3 id="hours-day-title">{t('{0} hours', t(openDay))}</h3>
          <CloseButton label={t('Close {0} hours', t(openDay))} onClick={() => setOpenDay(null)} /></div>
        {!shown.some(range => range.day === openDay) && <p className="muted">{t('No hours on {0}.', t(openDay))}</p>}
        <div className="assignment-grid">{shown.map((range, index) => ({ range, index })).filter(item => item.range.day === openDay).map(({ index }, position) =>
          <fieldset key={index} className="sprint-stack" disabled={busy}>
            <legend>{t('Time range {0}', position + 1)}</legend>
            {timeFields(index, 'manual')}
            <Button variant="secondary" onClick={() => commit(draft.ranges.filter((_, other) => other !== index), 'manual')}>{t('Remove time range')}</Button>
          </fieldset>)}</div>
        <Button variant="secondary" disabled={busy || !freeRange(draft.ranges, openDay)} onClick={() => commit([...draft.ranges, freeRange(draft.ranges, openDay)!], 'manual')}>
          {t('Add time range for {0}', t(openDay))}</Button>
      </section> : <p className="muted">{t('Select a day to edit its hours. Changes appear in the calendar below at once and are stored only when you save.')}</p>}</div>
      <div className="admin-actions">
        <Button type="submit" variant="secondary" disabled={blocked} loading={action.busy}>{t('Save manual changes')}</Button>
        {discard}
      </div>
    </form>
    <section className="hours-calendar" aria-labelledby="hours-calendar-title">
      <h3 id="hours-calendar-title">{t('Interactive Calendar')}</h3>
      <HoursCalendar ranges={draft.ranges} live={live} onLive={showLive} onCommit={(next, key) => commit(next, 'calendar', key)}
        onUndo={() => reset(undoDraft)} canUndo={draft.steps.length > 0} disabled={busy} timeFields={index => timeFields(index, 'calendar')}
        actions={<>
          {problem && !live && <Alert tone="error">{problem}</Alert>}
          <div className="admin-actions">
            <Button disabled={blocked} loading={action.busy} onClick={store}>{t('Save working hours')}</Button>
            <span className="muted" role="status">{changed ? t('Unsaved: {0}', summary.map(item => t(item.day)).join(', ')) : t('No unsaved changes')}</span>
          </div>
        </>} />
    </section>
    <details className="hours-day"><summary>{t('Date Range Preview')}</summary>
      <p className="muted">{t('Preview up to 42 days using the weekly pattern. Saving updates the weekly pattern for every week.')}</p>
      <div className="admin-filters">
        <DateField label={t('Preview from')} value={from} today={today} onValueChange={onFromChange} />
        <DateField label={t('Preview through')} value={to} today={today} onValueChange={onToChange} />
      </div>
      {preview ? <ul className="weekly-hours">{preview.map(item => <li key={item.date}><strong>{t(item.day)}</strong>
        <time dateTime={item.date}>{formatDateOnly(item.date)}</time>
        {item.ranges.length ? item.ranges.map((range, index) => <span key={index}>{range.start}–{range.end}</span>) : <span className="muted">{t('No hours')}</span>}
      </li>)}</ul> : <Alert>{t('Choose a range of up to 42 days. The end date must not be before the start date.')}</Alert>}
    </details>
    {reviewing && <Dialog title={t('Save calendar changes too?')} description={t('The whole week is saved together, and it includes changes made in the interactive calendar.')}
      onClose={() => setReviewing(false)}>
      <ul className="hours-review">{summary.map(item => <li key={item.day}><strong>{t(item.day)}</strong>
        <span><del>{item.before}</del> <ins>{item.after}</ins></span>
        {item.calendar && <span className="state-label">{t('Changed in the calendar')}</span>}</li>)}</ul>
      <div className="dialog-actions"><Button variant="secondary" onClick={() => setReviewing(false)}>{t('Keep editing')}</Button>
        <Button onClick={store}>{t('Save all changes')}</Button></div>
    </Dialog>}
  </div>
}
