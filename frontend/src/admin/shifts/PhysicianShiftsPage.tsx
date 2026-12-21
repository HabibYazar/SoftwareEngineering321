import { t, dateLocale } from '../../i18n'
import { useCallback, useLayoutEffect, useRef, useState, type CSSProperties, type FormEvent } from 'react'
import { hospitalDate } from '../../appointments/model'
import { DateField } from '../../components/DateField'
import { dayStart } from '../../analytics/operations'
import { adjacentCalendarDate, formatDateOnly } from '../../components/dateOnly'
import { Modal } from '../../components/Modal'
import { splitDoctor } from '../hours/doctorName'
import { matchesName } from '../../staff/filtering'
import { workflowMessage } from '../../sprintWorkflows/http'
import { useFeedback } from '../../components/FeedbackProvider'
import type { RegisterHeaderRefresh } from '../../components/refresh'
import { RefreshControl, useRefreshableResource } from '../../components/refreshFeedback'
import { useResource } from '../../components/useResource'
import { Alert, Button, Card, TextField } from '../../components/ui'
import { Resource, SelectField, TextArea, useAction, WorkflowPage } from '../../sprintWorkflows/ui'
import { hospitalLocalTime, shiftDuration, shiftLabels, validateShift, type Shift, type ShiftService, type ShiftType } from './model'
import { layoutShifts } from './timelineLayout'

const shiftTypes = Object.keys(shiftLabels) as ShiftType[]
const blank = { clinicianId: '', type: 'DAY' as ShiftType, start: '', end: '', endMode: 'date' as 'date' | 'duration', duration: '', note: '' }
type Draft = typeof blank & { id?: string; version?: number }

export function PhysicianShiftsPage({ service, demo, registerHeader }: {
  service?: ShiftService; demo: boolean; registerHeader?: RegisterHeaderRefresh
}) {
  return <WorkflowPage title={t("Physician shifts")} description={t("Plan continuous day, night and on-call shifts in Türkiye Time (UTC+03:00).")} demo={demo}>
    {service ? <ShiftPlanner service={service} demo={demo} registerHeader={registerHeader} /> :
      <Card className="sprint-stack"><h2>{t("Shift plan")}</h2>
        <Alert>{t("The shift planning API is unavailable. Weekly working hours remain available on their own page.")}</Alert>
        <ShiftFields draft={blank} doctors={[]} disabled onChange={() => {}} />
        <div><Button disabled>{t("Add shift")}</Button></div>
      </Card>}
  </WorkflowPage>
}

function ShiftPlanner({ service, demo, registerHeader }: { service: ShiftService; demo: boolean; registerHeader?: RegisterHeaderRefresh }) {
  const today = hospitalDate()
  const [from, setFrom] = useState(today)
  const [search, setSearch] = useState('')
  const [type, setType] = useState<ShiftType | ''>('')
  const [everyone, setEveryone] = useState(false)
  const to = adjacentCalendarDate(from, 6) ?? from
  const load = useCallback((signal: AbortSignal) => service.list(signal, { from, to }), [service, from, to])
  const loadDoctors = useCallback((signal: AbortSignal) => service.doctors(signal), [service])
  const shifts = useRefreshableResource(load, 'Physician shifts', demo)
  const doctors = useResource(loadDoctors)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [error, setError] = useState('')
  const action = useAction()
  const { confirm } = useFeedback()
  const blocked = action.busy || shifts.state.status !== 'success' || doctors.state.status !== 'success'
  const jump = (days: number) => { const next = adjacentCalendarDate(from, days); if (next) setFrom(next) }

  function save(event: FormEvent) {
    event.preventDefault()
    if (blocked || draft === null || shifts.state.status !== 'success') return
    const result = validateShift(draft, shifts.state.data, draft.id)
    if ('error' in result) { setError(result.error); return }
    void action.run(signal => service.save(result.input, signal, draft.id), () => {
      shifts.retry(); setDraft(null); return (demo ? 'Demo: ' : '') + 'Shift saved.'
    })
  }
  function create(clinicianId = '', day = '') {
    setError('')
    setDraft({ ...blank, clinicianId, ...(day ? { start: day + 'T08:00', end: day + 'T17:00' } : {}) })
  }
  function edit(shift: Shift) {
    setError('')
    setDraft({ ...blank, id: shift.id, version: shift.version, clinicianId: shift.clinicianId, type: shift.type,
      start: hospitalLocalTime(shift.startsAt), end: hospitalLocalTime(shift.endsAt), note: shift.note ?? '' })
  }
  function remove(id: string, startsAt: string) {
    confirm({ title: 'Delete shift?', description: t('Remove the shift starting') + ' ' + startsAt.replace('T', ' ') + '.',
      action: 'Delete shift', danger: true }, () => void action.run(signal => service.remove(id, signal), () => {
      shifts.retry(); setDraft(null); return (demo ? 'Demo: ' : '') + 'Shift removed.'
    }))
  }

  return <Card className="shift-board">
    <div className="shift-bar">
      <div className="shift-week"><button type="button" aria-label={t('Previous week')} onClick={() => jump(-7)}>‹</button>
        <button type="button" disabled={from === today} onClick={() => setFrom(today)}>{t('Today')}</button>
        <button type="button" aria-label={t('Next week')} onClick={() => jump(7)}>›</button>
        <strong>{formatDateOnly(from)} – {formatDateOnly(to)}</strong></div>
      <input type="search" className="text-field" aria-label={t('Find by name')} placeholder={t('Find by name')} value={search} onChange={e => setSearch(e.target.value)} />
      <div className="dash-key" role="group" aria-label={t('Shift type')}>{shiftTypes.map((item, i) => <button type="button" key={item} aria-pressed={type === item}
        onClick={() => setType(type === item ? '' : item)}><i data-series={i} />{t(shiftLabels[item])}</button>)}</div>
      <button type="button" className="chip" aria-pressed={everyone} onClick={() => setEveryone(!everyone)}>{t('Show all doctors')}</button>
      <Button disabled={blocked} onClick={() => create()}>{t("Add shift")}</Button>
    </div>
    <RefreshControl label={t("Refresh shifts")} pending={shifts.state.status === 'loading'} refreshing={shifts.refreshing}
      onRefresh={shifts.refresh} lastSuccess={shifts.lastSuccess} disabled={action.busy} registerHeader={registerHeader} />
    <Resource resource={doctors} loading="Loading doctors…">{people => <>
      {draft && <Modal title={t(draft.id ? 'Edit shift' : 'New shift')} onClose={() => { if (!action.busy) setDraft(null) }}>
        <form className="sprint-stack" onSubmit={save} noValidate>
          <ShiftFields draft={draft} doctors={people} disabled={blocked} onChange={next => { setDraft(next); setError('') }} />
          {(error || action.error) && <Alert tone="error">{t(error || workflowMessage(action.error))}</Alert>}
          <div className="admin-actions"><Button type="submit" disabled={blocked}>{t("Save shift")}</Button>
            <Button variant="secondary" disabled={action.busy} onClick={() => setDraft(null)}>{t("Cancel")}</Button>
            {draft.id && <Button variant="danger" disabled={blocked} onClick={() => remove(draft.id!, draft.start)}>{t("Delete shift")}</Button>}</div>
        </form></Modal>}
      <Resource resource={shifts.display} loading="Loading physician shifts…">{rows => <ShiftTimeline from={from} rows={rows.filter(row => !type || row.type === type)}
        people={people} everyone={everyone} search={search} disabled={blocked} onEdit={edit} onCreate={create} />}</Resource>
    </>}</Resource>
  </Card>
}

const WEEK = 7 * 86_400_000

/** Measures the week and the time text, so labels follow the window, the zoom level and the font. */
function useTimelineSize() {
  const track = useRef<HTMLDivElement>(null), line = useRef<HTMLSpanElement>(null), time = useRef<HTMLSpanElement>(null)
  const [size, setSize] = useState({ width: 900, line: 80, time: 42 })
  useLayoutEffect(() => {
    const measure = () => {
      const next = { width: track.current!.clientWidth, line: Math.ceil(line.current!.offsetWidth), time: Math.ceil(time.current!.offsetWidth) }
      setSize(old => old.width === next.width && old.line === next.line && old.time === next.time ? old : next)
    }
    measure()
    const watch = new ResizeObserver(measure)
    for (const item of [track, line, time]) watch.observe(item.current!)
    return () => watch.disconnect()
  }, [])
  return { size, track, line, time }
}

/** One row per doctor and one column per day. A night shift is one bar that crosses midnight. */
function ShiftTimeline({ from, rows, people, everyone, search, disabled, onEdit, onCreate }: {
  from: string; rows: Shift[]; people: { id: string; name: string }[]; everyone: boolean; search: string; disabled: boolean
  onEdit: (shift: Shift) => void; onCreate: (clinicianId: string, day: string) => void
}) {
  const start = dayStart(from), now = Date.now()
  const { size, track, line, time } = useTimelineSize()
  const days = Array.from({ length: 7 }, (_, i) => adjacentCalendarDate(from, i)!)
  const visible = rows.filter(row => Date.parse(row.startsAt) < start + WEEK && Date.parse(row.endsAt) > start)
  const busy = new Set(visible.map(row => row.clinicianId))
  const names = new Map(people.map(doctor => [doctor.id, doctor.name]))
  for (const row of visible) if (!names.has(row.clinicianId)) names.set(row.clinicianId, row.clinicianName ?? t('Doctor unavailable'))
  const lines = [...names].filter(([id, name]) => (everyone || busy.has(id)) && matchesName(name, search)).sort((a, b) => a[1].localeCompare(b[1], 'tr'))
  const place = (time: number) => Math.min(100, Math.max(0, (time - start) / WEEK * 100))
  // Doctors on duty in each three-hour block of the week.
  const cover = Array.from({ length: 56 }, (_, i) => new Set(visible.filter(row => Date.parse(row.startsAt) < start + (i + 1) * 10_800_000
    && Date.parse(row.endsAt) > start + i * 10_800_000).map(row => row.clinicianId)).size)
  const peak = Math.max(1, ...cover)
  const span = (row: Shift) => hospitalLocalTime(row.startsAt).slice(11) + '–' + hospitalLocalTime(row.endsAt).slice(11)
  return <div className="shift-scroll" role="region" aria-label={t('Shift plan')} tabIndex={0}><div className="shift-chart">
    <div className="shift-row shift-head"><span>{lines.length} {t('doctors')}
      <span className="shift-sample" aria-hidden="true"><span ref={line}>00:00–00:00</span><span ref={time}>00:00–</span></span></span><div ref={track}>{days.map(day => <div key={day} data-today={day === hospitalDate() || undefined}>
      {new Intl.DateTimeFormat(dateLocale(), { weekday: 'short', day: 'numeric', timeZone: 'UTC' }).format(new Date(day + 'T12:00:00Z'))}</div>)}</div></div>
    <div className="shift-row shift-cover"><span>{t('On duty')}</span><div>{cover.map((value, i) => <i key={i} data-empty={!value || undefined}
      title={hospitalLocalTime(new Date(start + i * 10_800_000).toISOString()).replace('T', ' ') + ' · ' + value + ' ' + t('doctors')}><b style={{ height: value / peak * 100 + '%' }} /></i>)}</div></div>
    {lines.map(([id, name]) => {
      const own = visible.filter(row => row.clinicianId === id)
      const boxes = own.map(row => ({ left: place(Date.parse(row.startsAt)), right: place(Date.parse(row.endsAt)) }))
      const placed = layoutShifts(boxes.map(box => ({ left: box.left / 100 * size.width, right: box.right / 100 * size.width })), size.width, size.line, size.time)
      const lanes = Math.max(1, ...placed.map(item => item.lane + 1))
      return <div className="shift-row" key={id} style={{ '--lanes': lanes } as CSSProperties}><span title={name}>{splitDoctor(name).name}</span><div>
      {days.map(day => <button type="button" className="shift-cell" key={day} disabled={disabled} tabIndex={-1}
        aria-label={t('Add shift') + ' · ' + name + ' · ' + formatDateOnly(day)} title={t('Add shift')} onClick={() => onCreate(id, day)} />)}
      {own.map((row, i) => {
        const { left, right } = boxes[i], { lane, label } = placed[i]
        return <button type="button" className="shift-block" key={row.id} disabled={disabled} data-series={shiftTypes.indexOf(row.type)} data-label={label}
          style={{ left: left + '%', width: right - left + '%', '--lane': lane } as CSSProperties} onClick={() => onEdit(row)}
          aria-label={name + ' · ' + t(shiftLabels[row.type]) + ' · ' + formatDateOnly(hospitalLocalTime(row.startsAt).slice(0, 10)) + ' ' + span(row)}
          title={t(shiftLabels[row.type]) + ' · ' + span(row) + ' · ' + (row.durationHours ?? shiftDuration(row.startsAt, row.endsAt)) + ' ' + t('h') + (row.note ? '\n' + row.note : '')}>
          <span>{label === 'stacked' ? <>{span(row).slice(0, 6)}<br />{span(row).slice(6)}</> : span(row)}</span></button>
      })}
      {now > start && now < start + WEEK && <i className="shift-now" style={{ left: place(now) + '%' }} />}
    </div></div>
    })}
    {!visible.length && <p role="status">{t("No shifts scheduled.")}</p>}
  </div></div>
}

function ShiftDateTime({ label, value, disabled, onChange }: {
  label: string; value: string; disabled: boolean; onChange: (next: string) => void
}) {
  const [date, time] = value.split('T')
  return <>
    <DateField label={label + ' ' + t('date')} required today={hospitalDate()} value={date} disabled={disabled}
      onValueChange={next => onChange(next + 'T' + (time ?? ''))} />
    <TextField label={label + ' · ' + t('Türkiye Time (UTC+03:00)')} required type="time" step={900} value={time ?? ''} disabled={disabled}
      onChange={event => onChange(date + 'T' + event.target.value)} />
  </>
}

function ShiftFields({ draft, doctors, disabled, onChange }: {
  draft: Draft; doctors: { id: string; name: string }[]; disabled: boolean; onChange: (draft: Draft) => void
}) {
  return <div className="admin-filters">
    <SelectField label={t("Physician")} required value={draft.clinicianId} disabled={disabled}
      onChange={event => onChange({ ...draft, clinicianId: event.target.value })}>
      <option value="">{t("Select a physician")}</option>{doctors.map(doctor => <option key={doctor.id} value={doctor.id}>{doctor.name}</option>)}
    </SelectField>
    <SelectField label={t("Shift type")} value={draft.type} disabled={disabled}
      onChange={event => onChange({ ...draft, type: event.target.value as ShiftType })}>
      {Object.entries(shiftLabels).map(([value, name]) => <option key={value} value={value}>{t(name)}</option>)}
    </SelectField>
    <ShiftDateTime label={t("Start")} value={draft.start} disabled={disabled}
      onChange={start => onChange({ ...draft, start })} />
    <SelectField label={t("Enter shift end by")} value={draft.endMode} disabled={disabled}
      onChange={event => onChange({ ...draft, endMode: event.target.value as Draft['endMode'] })}>
      <option value="date">{t("End date and time")}</option><option value="duration">{t("Duration in hours")}</option>
    </SelectField>
    {draft.endMode === 'date' ? <ShiftDateTime label={t("End")} value={draft.end} disabled={disabled}
      onChange={end => onChange({ ...draft, end })} />
      : <TextField label={t("Duration (hours)")} required type="number" min={0.25} max={8784} step={0.25} disabled={disabled} value={draft.duration}
        onChange={event => onChange({ ...draft, duration: event.target.value })} />}
    <TextArea label={t("Shift note")} maxLength={500} disabled={disabled} value={draft.note}
      onChange={event => onChange({ ...draft, note: event.target.value })} />
  </div>
}
