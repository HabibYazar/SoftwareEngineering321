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

const stamp = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Istanbul', dateStyle: 'medium', timeStyle: 'short' })
const blank = { clinicianId: '', type: 'DAY' as ShiftType, start: '', end: '', endMode: 'date' as 'date' | 'duration', duration: '', note: '' }
type Draft = typeof blank & { id?: string; version?: number }

export function PhysicianShiftsPage({ service, demo, registerHeader }: {
  service?: ShiftService; demo: boolean; registerHeader?: RegisterHeaderRefresh
}) {
  return <WorkflowPage title="Physician shifts" description="Plan continuous day, night and on-call shifts in hospital time." demo={demo}>
    {service ? <ShiftPlanner service={service} demo={demo} registerHeader={registerHeader} /> :
      <Card className="sprint-stack"><h2>Shift plan</h2>
        <Alert>The shift planning API is unavailable. Weekly working hours remain available on their own page.</Alert>
        <ShiftFields draft={blank} doctors={[]} disabled onChange={() => {}} />
        <div><Button disabled>Add shift</Button></div>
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

  return <Card className="sprint-stack"><div className="admin-heading-row"><h2>Shift plan</h2>
    <Button disabled={blocked || !!draft} onClick={() => { setError(''); setDraft(blank) }}>Add shift</Button>
  </div>
    {!demo && <form className="admin-filters" onSubmit={event => {
      event.preventDefault()
      const { from, to } = filter
      if (!isDateOnly(from) || !isDateOnly(to) || to < from || to > (adjacentCalendarDate(from, 366) ?? '9999-12-31')) {
        setFilterError('Choose an ordered date range of no more than 366 days after the start date.'); return
      }
      setFilterError(''); setWindow({ from, to })
    }}>
      <DateField label="Shifts from" value={filter.from} today={today} onValueChange={from => setFilter({ ...filter, from })} />
      <DateField label="Shifts through" value={filter.to} today={today} onValueChange={to => setFilter({ ...filter, to })} />
      <div className="admin-actions"><Button type="submit" disabled={!!draft || action.busy}>Show shifts</Button></div>
      {filterError && <Alert tone="error">{filterError}</Alert>}
    </form>}
    <RefreshControl label="Refresh shifts" pending={shifts.state.status === 'loading'} refreshing={shifts.refreshing}
      onRefresh={shifts.refresh} lastSuccess={shifts.lastSuccess} disabled={action.busy} registerHeader={registerHeader} />
    <Resource resource={doctors} loading="Loading doctors…">{people => <>
      {draft && <form className="sprint-stack" onSubmit={save} noValidate>
        <h3>{draft.id ? 'Edit shift' : 'New shift'}</h3>
        <ShiftFields draft={draft} doctors={people} disabled={blocked} onChange={next => { setDraft(next); setError('') }} />
        {error && <Alert tone="error">{error}</Alert>}
        <div className="admin-actions"><Button type="submit" disabled={blocked}>Save shift</Button>
          <Button variant="secondary" disabled={action.busy} onClick={() => setDraft(null)}>Cancel</Button></div>
      </form>}
      <Resource resource={shifts.display} loading="Loading physician shifts…">{rows => rows.length
        ? <ul className="clinical-card-list">{[...rows].sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt)).map(row => <li key={row.id}>
          <div><strong>{row.clinicianName ?? people.find(doctor => doctor.id === row.clinicianId)?.name ?? 'Doctor unavailable'}</strong>
            <p>{shiftLabels[row.type]} · {row.durationHours ?? shiftDuration(row.startsAt, row.endsAt)} hours</p>
            <p><time dateTime={row.startsAt}>{stamp.format(new Date(row.startsAt))}</time>
              {' to '}<time dateTime={row.endsAt}>{stamp.format(new Date(row.endsAt))}</time></p>
            {row.note && <p className="sprint-multiline">{row.note}</p>}
          </div>
          <div className="admin-actions">
            <Button variant="secondary" disabled={blocked || !!draft} onClick={() => edit(row)}>Edit shift</Button>
            <Button variant="danger" disabled={blocked || !!draft} onClick={() => {
              confirm({ title: 'Delete shift?', description: 'Remove the shift starting ' + stamp.format(new Date(row.startsAt)) + '.',
                action: 'Delete shift', danger: true }, () => void action.run(signal => service.remove(row.id, signal), () => {
                shifts.retry(); return (demo ? 'Demo: ' : '') + 'Shift removed.'
              }))
            }}>Delete shift</Button>
          </div>
        </li>)}</ul> : <p role="status">No shifts scheduled.</p>}
      </Resource>
    </>}</Resource>
  </Card>
}

function ShiftFields({ draft, doctors, disabled, onChange }: {
  draft: Draft; doctors: { id: string; name: string }[]; disabled: boolean; onChange: (draft: Draft) => void
}) {
  return <div className="admin-filters">
    <SelectField label="Physician" required value={draft.clinicianId} disabled={disabled}
      onChange={event => onChange({ ...draft, clinicianId: event.target.value })}>
      <option value="">Select a physician</option>{doctors.map(doctor => <option key={doctor.id} value={doctor.id}>{doctor.name}</option>)}
    </SelectField>
    <SelectField label="Shift type" value={draft.type} disabled={disabled}
      onChange={event => onChange({ ...draft, type: event.target.value as ShiftType })}>
      {Object.entries(shiftLabels).map(([value, name]) => <option key={value} value={value}>{name}</option>)}
    </SelectField>
    <TextField label="Start (hospital time)" required type="datetime-local" step={900} disabled={disabled}
      value={draft.start} onChange={event => onChange({ ...draft, start: event.target.value })} />
    <SelectField label="Enter shift end by" value={draft.endMode} disabled={disabled}
      onChange={event => onChange({ ...draft, endMode: event.target.value as Draft['endMode'] })}>
      <option value="date">End date and time</option><option value="duration">Duration in hours</option>
    </SelectField>
    {draft.endMode === 'date' ? <TextField label="End (hospital time)" required type="datetime-local" step={900} disabled={disabled}
      value={draft.end} onChange={event => onChange({ ...draft, end: event.target.value })} />
      : <TextField label="Duration (hours)" required type="number" min={0.25} max={8784} step={0.25} disabled={disabled} value={draft.duration}
        onChange={event => onChange({ ...draft, duration: event.target.value })} />}
    <TextArea label="Shift note" maxLength={500} disabled={disabled} value={draft.note}
      onChange={event => onChange({ ...draft, note: event.target.value })} />
  </div>
}
