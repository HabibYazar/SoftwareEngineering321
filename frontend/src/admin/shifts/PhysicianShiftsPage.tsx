import { t, dateLocale } from '../../i18n'
import { useCallback, useState, type FormEvent } from 'react'
import { hospitalDate } from '../../appointments/model'
import { DateField } from '../../components/DateField'
import { adjacentCalendarDate, isDateOnly } from '../../components/dateOnly'
import { useFeedback } from '../../components/FeedbackProvider'
import type { RegisterHeaderRefresh } from '../../components/refresh'
import { RefreshControl, useRefreshableResource } from '../../components/refreshFeedback'
import { useResource } from '../../components/useResource'
import { Alert, Button, Card, TextField } from '../../components/ui'
import { Resource, SelectField, TextArea, useAction, WorkflowPage } from '../../sprintWorkflows/ui'
import { hospitalLocalTime, shiftDuration, shiftLabels, validateShift, type Shift, type ShiftService, type ShiftType, type ShiftWindow } from './model'

const stamp = () => new Intl.DateTimeFormat(dateLocale(), { timeZone: 'Europe/Istanbul', dateStyle: 'medium', timeStyle: 'short' })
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
  const [filter, setFilter] = useState(() => ({ from: today, to: adjacentCalendarDate(today, 30) ?? today }))
  const [window, setWindow] = useState<ShiftWindow>()
  const [filterError, setFilterError] = useState('')
  const load = useCallback((signal: AbortSignal) => service.list(signal, window), [service, window])
  const loadDoctors = useCallback((signal: AbortSignal) => service.doctors(signal), [service])
  const shifts = useRefreshableResource(load, 'Physician shifts', demo)
  const doctors = useResource(loadDoctors)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [error, setError] = useState('')
  const action = useAction()
  const { confirm } = useFeedback()
  const blocked = action.busy || shifts.state.status !== 'success' || doctors.state.status !== 'success'

  function save(event: FormEvent) {
    event.preventDefault()
    if (blocked || draft === null || shifts.state.status !== 'success') return
    const result = validateShift(draft, shifts.state.data, draft.id)
    if ('error' in result) { setError(result.error); return }
    void action.run(signal => service.save(result.input, signal, draft.id), () => {
      shifts.retry(); setDraft(null); return (demo ? 'Demo: ' : '') + 'Shift saved.'
    })
  }

  function edit(shift: Shift) {
    setError('')
    setDraft({ ...blank, id: shift.id, version: shift.version, clinicianId: shift.clinicianId, type: shift.type,
      start: hospitalLocalTime(shift.startsAt), end: hospitalLocalTime(shift.endsAt), note: shift.note ?? '' })
  }

  return <Card className="sprint-stack"><div className="admin-heading-row"><h2>{t("Shift plan")}</h2>
    <Button disabled={blocked || !!draft} onClick={() => { setError(''); setDraft(blank) }}>{t("Add shift")}</Button>
  </div>
    {!demo && <form className="admin-filters" onSubmit={event => {
      event.preventDefault()
      const { from, to } = filter
      if (!isDateOnly(from) || !isDateOnly(to) || to < from || to > (adjacentCalendarDate(from, 366) ?? '9999-12-31')) {
        setFilterError('Choose an ordered date range of no more than 366 days after the start date.'); return
      }
      setFilterError(''); setWindow({ from, to })
    }}>
      <DateField label={t("Shifts from")} value={filter.from} today={today} onValueChange={from => setFilter({ ...filter, from })} />
      <DateField label={t("Shifts through")} value={filter.to} today={today} onValueChange={to => setFilter({ ...filter, to })} />
      <div className="admin-actions"><Button type="submit" disabled={!!draft || action.busy}>{t("Show shifts")}</Button></div>
      {filterError && <Alert tone="error">{filterError}</Alert>}
    </form>}
    <RefreshControl label={t("Refresh shifts")} pending={shifts.state.status === 'loading'} refreshing={shifts.refreshing}
      onRefresh={shifts.refresh} lastSuccess={shifts.lastSuccess} disabled={action.busy} registerHeader={registerHeader} />
    <Resource resource={doctors} loading="Loading doctors…">{people => <>
      {draft && <form className="sprint-stack" onSubmit={save} noValidate>
        <h3>{t(draft.id ? 'Edit shift' : 'New shift')}</h3>
        <ShiftFields draft={draft} doctors={people} disabled={blocked} onChange={next => { setDraft(next); setError('') }} />
        {error && <Alert tone="error">{t(error)}</Alert>}
        <div className="admin-actions"><Button type="submit" disabled={blocked}>{t("Save shift")}</Button>
          <Button variant="secondary" disabled={action.busy} onClick={() => setDraft(null)}>{t("Cancel")}</Button></div>
      </form>}
      <Resource resource={shifts.display} loading="Loading physician shifts…">{rows => rows.length
        ? <ul className="clinical-card-list">{[...rows].sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt)).map(row => <li key={row.id}>
          <div><strong>{row.clinicianName ?? people.find(doctor => doctor.id === row.clinicianId)?.name ?? 'Doctor unavailable'}</strong>
            <p>{t(shiftLabels[row.type])} · {row.durationHours ?? shiftDuration(row.startsAt, row.endsAt)} {t("hours")}</p>
            <p><time dateTime={row.startsAt}>{stamp().format(new Date(row.startsAt))}</time>
              {' '+t('to')+' '}<time dateTime={row.endsAt}>{stamp().format(new Date(row.endsAt))}</time></p>
            {row.note && <p className="sprint-multiline">{row.note}</p>}
          </div>
          <div className="admin-actions">
            <Button variant="secondary" disabled={blocked || !!draft} onClick={() => edit(row)}>{t("Edit shift")}</Button>
            <Button variant="danger" disabled={blocked || !!draft} onClick={() => {
              confirm({ title: 'Delete shift?', description: t('Remove the shift starting') + ' ' + stamp().format(new Date(row.startsAt)) + '.',
                action: 'Delete shift', danger: true }, () => void action.run(signal => service.remove(row.id, signal), () => {
                shifts.retry(); return (demo ? 'Demo: ' : '') + 'Shift removed.'
              }))
            }}>{t("Delete shift")}</Button>
          </div>
        </li>)}</ul> : <p role="status">{t("No shifts scheduled.")}</p>}
      </Resource>
    </>}</Resource>
  </Card>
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
      {Object.entries(shiftLabels).map(([value, name]) => <option key={value} value={value}>{name}</option>)}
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
