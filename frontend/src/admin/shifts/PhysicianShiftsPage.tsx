import { language, t } from '../../i18n/language'
import { useCallback, useMemo, useState, type Dispatch, type FormEvent, type SetStateAction } from 'react'
import '../../analytics/analytics.css'
import { hospitalDate } from '../../appointments/model'
import { physicianShiftsPath } from '../../auth/routing'
import { Kpi } from '../../components/charts/ChartCard'
import { Pagination, SortHeader, useTable, type Sort } from '../../components/DataTable'
import { DateField } from '../../components/DateField'
import { DateTimeField } from '../../components/TimeField'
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
import { WeekTimeline } from './WeekTimeline'
import { weekDates, weekStart } from './shiftWeek'
import './shifts.css'

const blank = { clinicianId: '', type: 'DAY' as ShiftType, start: '', end: '', endMode: 'date' as 'date' | 'duration', duration: '', note: '' }
type Draft = typeof blank & { id?: string; version?: number }
type Column = 'name' | 'type' | 'startsAt' | 'endsAt' | 'duration' | 'state'
const minutesOf = (shift: Shift) => shiftDuration(shift.startsAt, shift.endsAt) * 60
const read = (row: ShiftRow, column: Column) => column === 'duration' ? minutesOf(row) : column === 'type' ? t(shiftLabels[row.type])
  : column === 'state' ? t(shiftStateLabels[shiftState(row)]) : column === 'name' ? row.name : Date.parse(row[column])
const byStart: Sort<Column> = { column: 'startsAt', descending: false }
const noFilters = { doctor: '', type: '', state: '' }
type View = 'table' | 'roster' | 'week'
const viewLabels: Record<View, string> = { table: 'List', roster: 'Roster', week: 'Week' }

export function PhysicianShiftsPage({ service, demo, registerHeader }: {
  service?: ShiftService; demo: boolean; registerHeader?: RegisterHeaderRefresh
}) {
  return <WorkflowPage path={physicianShiftsPath} demo={demo}>
    {service ? <ShiftPlanner service={service} demo={demo} registerHeader={registerHeader} /> :
      <Card className="sprint-stack"><h2>{t('Shift Plan')}</h2>
        <Alert>{t('Shift planning needs the HMS server. Weekly working hours remain available on their own page.')}</Alert>
        <div><Button disabled>{t('Add shift')}</Button></div>
      </Card>}
  </WorkflowPage>
}

function ShiftPlanner({ service, demo, registerHeader }: { service: ShiftService; demo: boolean; registerHeader?: RegisterHeaderRefresh }) {
  const today = hospitalDate()
  const [period, setPeriod] = useState<ShiftWindow>(() => ({ from: adjacentCalendarDate(today, -7) ?? today, to: adjacentCalendarDate(today, 23) ?? today }))
  const [window, setWindow] = useState(period)
  const [periodError, setPeriodError] = useState('')
  const [view, setView] = useState<View>('table')
  const [monday, setMonday] = useState(() => weekStart(today))
  const [filters, setFilters] = useState(noFilters)
  // Hafta görünümü yalnızca o haftayı ister; Liste ve Roster kendi tarih aralığını korur.
  const shownWindow = useMemo(() => view === 'week' ? { from: monday, to: weekDates(monday)[6] } : window, [view, monday, window])
  const load = useCallback((signal: AbortSignal) => service.list(signal, shownWindow), [service, shownWindow])
  const loadDoctors = useCallback((signal: AbortSignal) => service.doctors(signal), [service])
  const doctors = useResource(loadDoctors)
  const shifts = useRefreshableResource(load, t('Physician shifts'), demo, 0, [doctors])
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
      shifts.retry(); setDraft(null); return (demo ? t('Demo: Shift saved.') : t('Shift saved.'))
    })
  }
  function open(next: Draft) { setError(''); action.clear(); setDraft(next) }
  function edit(shift: Shift) {
    open({ ...blank, id: shift.id, version: shift.version, clinicianId: shift.clinicianId, type: shift.type,
      start: hospitalLocalTime(shift.startsAt), end: hospitalLocalTime(shift.endsAt), note: shift.note ?? '' })
  }
  function remove(shift: ShiftRow) {
    confirm({ title: t('Delete shift?'), description: t('Remove the shift of {0} starting {1}.', shift.name, formatDateTime(shift.startsAt)),
      action: t('Delete shift'), danger: true }, () => void action.run(signal => service.remove(shift.id, signal), () => {
      shifts.retry(); return (demo ? t('Demo: Shift removed.') : t('Shift removed.'))
    }))
  }

  return <>
    <div className="shift-tools">
      {view === 'week' && <WeekNavigation monday={monday} today={today} onChange={setMonday} />}
      {!demo && view !== 'week' && <form className="filter-row" onSubmit={event => {
        event.preventDefault()
        const { from, to } = period
        if (!isDateOnly(from) || !isDateOnly(to) || to < from || to > (adjacentCalendarDate(from, 365) ?? '9999-12-31')) {
          setPeriodError(t('Choose a range of up to 366 days. The end date must not be before the start date.')); return
        }
        setPeriodError(''); setWindow({ from, to }); setFilters(noFilters)
      }}>
        <DateField label={t('From')} value={period.from} today={today} onValueChange={from => setPeriod(previous => ({ ...previous, from }))} />
        <DateField label={t('To')} value={period.to} today={today} onValueChange={to => setPeriod(previous => ({ ...previous, to }))} />
        <Button type="submit" variant="secondary" disabled={action.busy}>{t('Show shifts')}</Button>
      </form>}
      <RefreshControl label={t('Refresh shifts')} pending={shifts.loading} refreshing={shifts.refreshing}
        onRefresh={shifts.refresh} lastSuccess={shifts.lastSuccess} disabled={action.busy} registerHeader={registerHeader} />
      <div className="segmented" role="group" aria-label={t('View')}>
        {(Object.keys(viewLabels) as View[]).map(key => <button key={key} type="button" aria-pressed={view === key} onClick={() => setView(key)}>{t(viewLabels[key])}</button>)}
      </div>
      <Button disabled={blocked} onClick={() => open(blank)}><Icon name="plus" /> {t('Add shift')}</Button>
    </div>
    {periodError && view !== 'week' && <Alert tone="error">{periodError}</Alert>}
    <Resource resource={{ ...doctors, state: doctors.lastSuccess ?? doctors.state }} loading={t('Loading doctors…')}>{people => <>
      <Resource resource={shifts.display} loading={t('Loading physician shifts…')}>{rows =>
        <ShiftBoard key={window.from + window.to} rows={rows} people={people} view={view} window={demo && view !== 'week' ? undefined : shownWindow} today={today} blocked={blocked}
          filters={filters} onFilters={setFilters}
          onEdit={edit} onRemove={remove} />}</Resource>
      {draft && <Dialog className="app-drawer" title={draft.id ? t('Edit Shift') : t('New Shift')} description={t('Times use the hospital time zone. One shift may last several days.')} onClose={() => setDraft(null)}>
        <form className="shift-form" onSubmit={save} noValidate>
          <ShiftFields draft={draft} doctors={people} today={today} disabled={blocked} onChange={next => { setDraft(next); setError('') }} />
          {(error || action.error) && <Alert tone="error">{error || t(action.error!.message)}</Alert>}
          <div className="dialog-actions"><Button variant="secondary" disabled={action.busy} onClick={() => setDraft(null)}>{t('Cancel')}</Button>
            <Button type="submit" disabled={blocked} loading={action.busy}>{t('Save shift')}</Button></div>
        </form>
      </Dialog>}
    </>}</Resource>
  </>
}

function WeekNavigation({ monday, today, onChange }: { monday: string; today: string; onChange: (monday: string) => void }) {
  const current = weekStart(today)
  const move = (days: number) => { const next = adjacentCalendarDate(monday, days); if (next) onChange(next) }
  return <div className="shift-week" role="group" aria-label={t('Week')}>
    <IconButton icon="chevronLeft" label={t('Previous week')} onClick={() => move(-7)} />
    <strong aria-live="polite">{formatDay(monday)} – {formatDay(weekDates(monday)[6])}</strong>
    <IconButton icon="chevronRight" label={t('Next week')} onClick={() => move(7)} />
    <Button variant="secondary" disabled={monday === current} onClick={() => onChange(current)}>{t('Current week')}</Button>
  </div>
}

function ShiftBoard({ rows: shifts, people, view, window, today, blocked, filters, onFilters: setFilters, onEdit, onRemove }: {
  filters: typeof noFilters; onFilters: Dispatch<SetStateAction<typeof noFilters>>
  rows: Shift[]; people: { id: string; name: string }[]; view: View; window?: ShiftWindow; today: string; blocked: boolean
  onEdit: (shift: Shift) => void; onRemove: (shift: ShiftRow) => void
}) {
  const set = (values: Partial<typeof noFilters>) => setFilters(previous => ({ ...previous, ...values }))
  const rows: ShiftRow[] = useMemo(() => {
    const names = new Map(people.map(person => [person.id, person.name]))
    return shifts.map(shift => ({ ...shift, name: shift.clinicianName ?? names.get(shift.clinicianId) ?? t('Doctor unavailable') }))
  }, [shifts, people, language()])
  const shown = useMemo(() => rows.filter(row => (!filters.doctor || row.clinicianId === filters.doctor) && (!filters.type || row.type === filters.type)
    && (!filters.state || shiftState(row) === filters.state)), [rows, filters])
  const departments = useMemo(() => new Map(people.flatMap(({ id, name }) => {
    const at = name.lastIndexOf(' · ')
    return at < 0 ? [] : [[id, name.slice(at + 3)] as const]
  })), [people])
  const doctors = useMemo(() => [...new Map(rows.map(row => [row.clinicianId, row.name]))].sort((a, b) => a[1].localeCompare(b[1], 'tr')), [rows])
  const table = useTable(shown, byStart, read)
  const count = (state: ShiftState) => rows.filter(row => shiftState(row) === state).length
  const header = (column: Column, label: string) => <SortHeader column={column} sort={table.sort} onSort={table.setSort}>{label}</SortHeader>
  // Demo hizmeti tarih aralığı almaz; çizelge bugünden başlar.
  const roster = window ?? { from: today, to: adjacentCalendarDate(today, 60) ?? today }
  return <>
    <div className="kpi-grid">
      <Kpi label={t('Shifts')} value={rows.length} detail={window ? formatDay(window.from) + ' – ' + formatDay(window.to) : t('All planned shifts')} icon="calendarShift" />
      <Kpi label={t('In Progress')} value={count('ONGOING')} detail={t('On duty right now')} icon="clock" />
      <Kpi label={t('Upcoming')} value={count('UPCOMING')} detail={t('Not started yet')} icon="calendarClock" />
      <Kpi label={t('Completed')} value={count('COMPLETED')} detail={t('Planned end has passed')} icon="check" />
      <Kpi label={t('Continuous Duty')} value={rows.filter(row => minutesOf(row) > 1440).length} detail={t('Shifts longer than 24 hours')} icon="warning" />
    </div>
    <section className="table-card" aria-labelledby="shift-plan">
      <div className="table-toolbar"><h2 id="shift-plan">{t('Shift Plan')}</h2><span className="muted" role="status">{t('{0} of {1}', shown.length, rows.length)}</span></div>
      <div className="filter-row shift-filters">
        <SelectField label={t('Doctor')} value={filters.doctor} onChange={event => set({ doctor: event.target.value })}>
          <option value="">{t('All doctors')}</option>{doctors.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</SelectField>
        <SelectField label={t('Shift type')} value={filters.type} onChange={event => set({ type: event.target.value })}>
          <option value="">{t('All types')}</option>{shiftTypes.map(type => <option key={type} value={type}>{t(shiftLabels[type])}</option>)}</SelectField>
        <SelectField label={t('Status')} value={filters.state} onChange={event => set({ state: event.target.value })}>
          <option value="">{t('Any status')}</option>{Object.entries(shiftStateLabels).map(([state, label]) => <option key={state} value={state}>{t(label)}</option>)}</SelectField>
        {Object.values(filters).some(Boolean) && <Button variant="tertiary" onClick={() => setFilters(noFilters)}>{t('Clear filters')}</Button>}
      </div>
      {!shown.length ? <p className="table-empty" role="status">{t('No shifts scheduled.')}</p>
        : view === 'week' && window ? <WeekTimeline rows={shown} monday={window.from} today={today} departments={departments} blocked={blocked} onEdit={onEdit} />
        : view === 'roster'
        ? <DutyRoster rows={shown} window={roster} today={today} blocked={blocked} onEdit={onEdit} />
        : <><div className="table-scroll" role="region" aria-labelledby="shift-plan" tabIndex={0}>
          <table className="data-table shift-table"><thead><tr>{header('name', t('Doctor'))}{header('type', t('Type'))}{header('startsAt', t('Start'))}{header('endsAt', t('End'))}
            {header('duration', t('Duration'))}{header('state', t('Status'))}<th scope="col">{t('Note')}</th><th scope="col">{t('Actions')}</th></tr></thead>
            <tbody>{table.rows.map(row => <tr key={row.id}><th scope="row">{row.name}</th><td><ShiftTypeLabel type={row.type} /></td>
              <td className="nowrap"><time dateTime={row.startsAt}>{formatDateTime(row.startsAt)}</time></td>
              <td className="nowrap"><time dateTime={row.endsAt}>{formatDateTime(row.endsAt)}</time></td>
              <td className="nowrap">{formatDuration(minutesOf(row))}</td><td><ShiftStateLabel shift={row} /></td><td>{row.note ?? '–'}</td>
              <td><div className="admin-actions">
                <IconButton icon="edit" label={t('Edit the shift of {0}, {1}', row.name, formatDateTime(row.startsAt))} aria-haspopup="dialog" disabled={blocked} onClick={() => onEdit(row)} />
                <IconButton icon="trash" label={t('Delete the shift of {0}, {1}', row.name, formatDateTime(row.startsAt))} disabled={blocked} onClick={() => onRemove(row)} />
              </div></td></tr>)}</tbody></table>
        </div>{shown.length > 10 && <Pagination {...table.pagination} />}</>}
    </section>
  </>
}

function ShiftFields({ draft, doctors, today, disabled, onChange }: {
  draft: Draft; doctors: { id: string; name: string }[]; today: string; disabled: boolean; onChange: (draft: Draft) => void
}) {
  return <>
    <SelectField label={t('Doctor')} required value={draft.clinicianId} disabled={disabled}
      onChange={event => onChange({ ...draft, clinicianId: event.target.value })}>
      <option value="">{t('Select a doctor')}</option>{doctors.map(doctor => <option key={doctor.id} value={doctor.id}>{doctor.name}</option>)}
    </SelectField>
    <SelectField label={t('Shift type')} value={draft.type} disabled={disabled}
      onChange={event => onChange({ ...draft, type: event.target.value as ShiftType })}>
      {shiftTypes.map(type => <option key={type} value={type}>{t(shiftLabels[type])}</option>)}
    </SelectField>
    <DateTimeField label={t('Start')} required disabled={disabled} today={today} value={draft.start} onValueChange={start => onChange({ ...draft, start })} />
    <SelectField label={t('Enter the end by')} value={draft.endMode} disabled={disabled}
      onChange={event => onChange({ ...draft, endMode: event.target.value as Draft['endMode'] })}>
      <option value="date">{t('End date and time')}</option><option value="duration">{t('Duration in hours')}</option>
    </SelectField>
    {draft.endMode === 'date' ? <DateTimeField label={t('End')} required disabled={disabled} today={today} value={draft.end} onValueChange={end => onChange({ ...draft, end })} />
      : <TextField label={t('Duration (hours)')} required type="number" min={0.25} max={8784} step={0.25} disabled={disabled} value={draft.duration}
        onChange={event => onChange({ ...draft, duration: event.target.value })} />}
    <TextArea label={t('Shift note')} maxLength={500} disabled={disabled} value={draft.note}
      onChange={event => onChange({ ...draft, note: event.target.value })} />
  </>
}
