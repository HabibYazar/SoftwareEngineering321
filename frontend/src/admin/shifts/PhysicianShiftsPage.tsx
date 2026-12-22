import { useCallback, useMemo, useState, type FormEvent } from 'react'
import '../../analytics/analytics.css'
import { hospitalDate } from '../../appointments/model'
import { physicianShiftsPath } from '../../auth/routing'
import { Kpi } from '../../components/charts/ChartCard'
import { Pagination, SortHeader, useTable, type Sort } from '../../components/DataTable'
import { DateField } from '../../components/DateField'
import { adjacentCalendarDate, isDateOnly } from '../../components/dateOnly'
import { Dialog } from '../../components/Dialog'
import { useFeedback } from '../../components/FeedbackProvider'
import type { RegisterHeaderRefresh } from '../../components/refresh'
import { RefreshControl, useRefreshableResource } from '../../components/refreshFeedback'
import { formatDateTime, formatDay, formatDuration } from '../../components/time'
import { Alert, Button, Card, Icon, IconButton, TextField } from '../../components/ui'
import { useResource } from '../../components/useResource'
import { Resource, SelectField, TextArea, useAction, WorkflowPage } from '../../sprintWorkflows/ui'
import { DutyRoster, type ShiftRow } from './DutyRoster'
import { hospitalLocalTime, shiftDuration, shiftLabels, shiftState, shiftStateLabels, shiftTypes, validateShift,
  type Shift, type ShiftService, type ShiftState, type ShiftType, type ShiftWindow } from './model'
import { ShiftStateLabel, ShiftTypeLabel } from './ShiftTypeLabel'
import './shifts.css'

const blank = { clinicianId: '', type: 'DAY' as ShiftType, start: '', end: '', endMode: 'date' as 'date' | 'duration', duration: '', note: '' }
type Draft = typeof blank & { id?: string; version?: number }
type Column = 'name' | 'type' | 'startsAt' | 'endsAt' | 'duration' | 'state'
const minutesOf = (shift: Shift) => shiftDuration(shift.startsAt, shift.endsAt) * 60
const read = (row: ShiftRow, column: Column) => column === 'duration' ? minutesOf(row) : column === 'type' ? shiftLabels[row.type]
  : column === 'state' ? shiftStateLabels[shiftState(row)] : column === 'name' ? row.name : Date.parse(row[column])
const byStart: Sort<Column> = { column: 'startsAt', descending: false }
const noFilters = { doctor: '', type: '', state: '' }

export function PhysicianShiftsPage({ service, demo, registerHeader }: {
  service?: ShiftService; demo: boolean; registerHeader?: RegisterHeaderRefresh
}) {
  return <WorkflowPage path={physicianShiftsPath} demo={demo}>
    {service ? <ShiftPlanner service={service} demo={demo} registerHeader={registerHeader} /> :
      <Card className="sprint-stack"><h2>Shift Plan</h2>
        <Alert>Shift planning needs the HMS server. Weekly working hours remain available on their own page.</Alert>
        <div><Button disabled>Add shift</Button></div>
      </Card>}
  </WorkflowPage>
}

function ShiftPlanner({ service, demo, registerHeader }: { service: ShiftService; demo: boolean; registerHeader?: RegisterHeaderRefresh }) {
  const today = hospitalDate()
  const [period, setPeriod] = useState<ShiftWindow>(() => ({ from: adjacentCalendarDate(today, -7) ?? today, to: adjacentCalendarDate(today, 23) ?? today }))
  const [window, setWindow] = useState(period)
  const [periodError, setPeriodError] = useState('')
  const [view, setView] = useState<'table' | 'roster'>('table')
  const load = useCallback((signal: AbortSignal) => service.list(signal, window), [service, window])
  const loadDoctors = useCallback((signal: AbortSignal) => service.doctors(signal), [service])
  const doctors = useResource(loadDoctors)
  const shifts = useRefreshableResource(load, 'Physician shifts', demo, 0, [doctors])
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
  function open(next: Draft) { setError(''); action.clear(); setDraft(next) }
  function edit(shift: Shift) {
    open({ ...blank, id: shift.id, version: shift.version, clinicianId: shift.clinicianId, type: shift.type,
      start: hospitalLocalTime(shift.startsAt), end: hospitalLocalTime(shift.endsAt), note: shift.note ?? '' })
  }
  function remove(shift: ShiftRow) {
    confirm({ title: 'Delete shift?', description: 'Remove the shift of ' + shift.name + ' starting ' + formatDateTime(shift.startsAt) + '.',
      action: 'Delete shift', danger: true }, () => void action.run(signal => service.remove(shift.id, signal), () => {
      shifts.retry(); return (demo ? 'Demo: ' : '') + 'Shift removed.'
    }))
  }

  return <>
    <div className="shift-tools">
      {!demo && <form className="filter-row" onSubmit={event => {
        event.preventDefault()
        const { from, to } = period
        if (!isDateOnly(from) || !isDateOnly(to) || to < from || to > (adjacentCalendarDate(from, 365) ?? '9999-12-31')) {
          setPeriodError('Choose an ordered date range of up to 366 days.'); return
        }
        setPeriodError(''); setWindow({ from, to })
      }}>
        <DateField label="From" value={period.from} today={today} onValueChange={from => setPeriod(previous => ({ ...previous, from }))} />
        <DateField label="To" value={period.to} today={today} onValueChange={to => setPeriod(previous => ({ ...previous, to }))} />
        <Button type="submit" variant="secondary" disabled={action.busy}>Show shifts</Button>
      </form>}
      <RefreshControl label="Refresh shifts" pending={shifts.loading} refreshing={shifts.refreshing}
        onRefresh={shifts.refresh} lastSuccess={shifts.lastSuccess} disabled={action.busy} registerHeader={registerHeader} />
      <div className="segmented" role="group" aria-label="View">
        <button type="button" aria-pressed={view === 'table'} onClick={() => setView('table')}>List</button>
        <button type="button" aria-pressed={view === 'roster'} onClick={() => setView('roster')}>Roster</button>
      </div>
      <Button disabled={blocked} onClick={() => open(blank)}><Icon name="plus" /> Add shift</Button>
    </div>
    {periodError && <Alert tone="error">{periodError}</Alert>}
    <Resource resource={{ ...doctors, state: doctors.lastSuccess ?? doctors.state }} loading="Loading doctors…">{people => <>
      <Resource resource={shifts.display} loading="Loading physician shifts…">{rows =>
        <ShiftBoard key={window.from + window.to} rows={rows} people={people} view={view} window={demo ? undefined : window} today={today} blocked={blocked}
          onEdit={edit} onRemove={remove} />}</Resource>
      {draft && <Dialog className="app-drawer" title={draft.id ? 'Edit Shift' : 'New Shift'} description="Times use the hospital time zone. One shift may last several days." onClose={() => setDraft(null)}>
        <form className="shift-form" onSubmit={save} noValidate>
          <ShiftFields draft={draft} doctors={people} disabled={blocked} onChange={next => { setDraft(next); setError('') }} />
          {(error || action.error) && <Alert tone="error">{error || action.error!.message}</Alert>}
          <div className="dialog-actions"><Button variant="secondary" disabled={action.busy} onClick={() => setDraft(null)}>Cancel</Button>
            <Button type="submit" disabled={blocked} loading={action.busy}>Save shift</Button></div>
        </form>
      </Dialog>}
    </>}</Resource>
  </>
}

function ShiftBoard({ rows: shifts, people, view, window, today, blocked, onEdit, onRemove }: {
  rows: Shift[]; people: { id: string; name: string }[]; view: 'table' | 'roster'; window?: ShiftWindow; today: string; blocked: boolean
  onEdit: (shift: Shift) => void; onRemove: (shift: ShiftRow) => void
}) {
  const [filters, setFilters] = useState(noFilters)
  const set = (values: Partial<typeof noFilters>) => setFilters(previous => ({ ...previous, ...values }))
  const rows: ShiftRow[] = useMemo(() => {
    const names = new Map(people.map(person => [person.id, person.name]))
    return shifts.map(shift => ({ ...shift, name: shift.clinicianName ?? names.get(shift.clinicianId) ?? 'Doctor unavailable' }))
  }, [shifts, people])
  const shown = useMemo(() => rows.filter(row => (!filters.doctor || row.clinicianId === filters.doctor) && (!filters.type || row.type === filters.type)
    && (!filters.state || shiftState(row) === filters.state)), [rows, filters])
  const doctors = useMemo(() => [...new Map(rows.map(row => [row.clinicianId, row.name]))].sort((a, b) => a[1].localeCompare(b[1], 'tr')), [rows])
  const table = useTable(shown, byStart, read)
  const count = (state: ShiftState) => rows.filter(row => shiftState(row) === state).length
  const header = (column: Column, label: string) => <SortHeader column={column} sort={table.sort} onSort={table.setSort}>{label}</SortHeader>
  // Demo hizmeti tarih aralığı almaz; çizelge bugünden başlar.
  const roster = window ?? { from: today, to: adjacentCalendarDate(today, 60) ?? today }
  return <>
    <div className="kpi-grid">
      <Kpi label="Shifts" value={rows.length} detail={window ? formatDay(window.from) + ' – ' + formatDay(window.to) : 'All planned shifts'} icon="calendarShift" />
      <Kpi label="In Progress" value={count('ONGOING')} detail="On duty right now" icon="clock" />
      <Kpi label="Upcoming" value={count('UPCOMING')} detail="Not started yet" icon="calendarClock" />
      <Kpi label="Completed" value={count('COMPLETED')} detail="Planned end has passed" icon="check" />
      <Kpi label="Continuous Duty" value={rows.filter(row => minutesOf(row) > 1440).length} detail="Shifts longer than 24 hours" icon="warning" />
    </div>
    <section className="table-card" aria-labelledby="shift-plan">
      <div className="table-toolbar"><h2 id="shift-plan">Shift Plan</h2><span className="muted" role="status">{shown.length} of {rows.length}</span></div>
      <div className="filter-row shift-filters">
        <SelectField label="Doctor" value={filters.doctor} onChange={event => set({ doctor: event.target.value })}>
          <option value="">All doctors</option>{doctors.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</SelectField>
        <SelectField label="Shift type" value={filters.type} onChange={event => set({ type: event.target.value })}>
          <option value="">All types</option>{shiftTypes.map(type => <option key={type} value={type}>{shiftLabels[type]}</option>)}</SelectField>
        <SelectField label="Status" value={filters.state} onChange={event => set({ state: event.target.value })}>
          <option value="">Any status</option>{Object.entries(shiftStateLabels).map(([state, label]) => <option key={state} value={state}>{label}</option>)}</SelectField>
        {Object.values(filters).some(Boolean) && <Button variant="tertiary" onClick={() => setFilters(noFilters)}>Clear filters</Button>}
      </div>
      {!shown.length ? <p className="table-empty" role="status">No shifts scheduled.</p> : view === 'roster'
        ? <DutyRoster rows={shown} window={roster} today={today} blocked={blocked} onEdit={onEdit} />
        : <><div className="table-scroll" role="region" aria-labelledby="shift-plan" tabIndex={0}>
          <table className="data-table shift-table"><thead><tr>{header('name', 'Doctor')}{header('type', 'Type')}{header('startsAt', 'Start')}{header('endsAt', 'End')}
            {header('duration', 'Duration')}{header('state', 'Status')}<th scope="col">Note</th><th scope="col">Actions</th></tr></thead>
            <tbody>{table.rows.map(row => <tr key={row.id}><th scope="row">{row.name}</th><td><ShiftTypeLabel type={row.type} /></td>
              <td className="nowrap"><time dateTime={row.startsAt}>{formatDateTime(row.startsAt)}</time></td>
              <td className="nowrap"><time dateTime={row.endsAt}>{formatDateTime(row.endsAt)}</time></td>
              <td className="nowrap">{formatDuration(minutesOf(row))}</td><td><ShiftStateLabel shift={row} /></td><td>{row.note ?? '–'}</td>
              <td><div className="admin-actions">
                <IconButton icon="edit" label={'Edit the shift of ' + row.name + ', ' + formatDateTime(row.startsAt)} aria-haspopup="dialog" disabled={blocked} onClick={() => onEdit(row)} />
                <IconButton icon="trash" label={'Delete the shift of ' + row.name + ', ' + formatDateTime(row.startsAt)} disabled={blocked} onClick={() => onRemove(row)} />
              </div></td></tr>)}</tbody></table>
        </div>{shown.length > 10 && <Pagination {...table.pagination} />}</>}
    </section>
  </>
}

function ShiftFields({ draft, doctors, disabled, onChange }: {
  draft: Draft; doctors: { id: string; name: string }[]; disabled: boolean; onChange: (draft: Draft) => void
}) {
  return <>
    <SelectField label="Doctor" required value={draft.clinicianId} disabled={disabled}
      onChange={event => onChange({ ...draft, clinicianId: event.target.value })}>
      <option value="">Select a doctor</option>{doctors.map(doctor => <option key={doctor.id} value={doctor.id}>{doctor.name}</option>)}
    </SelectField>
    <SelectField label="Shift type" value={draft.type} disabled={disabled}
      onChange={event => onChange({ ...draft, type: event.target.value as ShiftType })}>
      {shiftTypes.map(type => <option key={type} value={type}>{shiftLabels[type]}</option>)}
    </SelectField>
    <TextField label="Start" required type="datetime-local" step={900} disabled={disabled}
      value={draft.start} onChange={event => onChange({ ...draft, start: event.target.value })} />
    <SelectField label="Enter the end by" value={draft.endMode} disabled={disabled}
      onChange={event => onChange({ ...draft, endMode: event.target.value as Draft['endMode'] })}>
      <option value="date">End date and time</option><option value="duration">Duration in hours</option>
    </SelectField>
    {draft.endMode === 'date' ? <TextField label="End" required type="datetime-local" step={900} disabled={disabled}
      value={draft.end} onChange={event => onChange({ ...draft, end: event.target.value })} />
      : <TextField label="Duration (hours)" required type="number" min={0.25} max={8784} step={0.25} disabled={disabled} value={draft.duration}
        onChange={event => onChange({ ...draft, duration: event.target.value })} />}
    <TextArea label="Shift note" maxLength={500} disabled={disabled} value={draft.note}
      onChange={event => onChange({ ...draft, note: event.target.value })} />
  </>
}
