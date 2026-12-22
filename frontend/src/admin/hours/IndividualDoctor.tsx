import { useCallback, useMemo, useState, type CSSProperties } from 'react'
import { noDepartment, twoHourBlocks, weekdays, type DoctorActivity, type StaffActivity } from '../../analytics/model'
import { ChartCard, Kpi } from '../../components/charts/ChartCard'
import { BarList, ChartEmpty, ColumnChart, formatNumber, formatPercent, Heatmap, RampLegend } from '../../components/charts/Charts'
import { adjacentCalendarDate } from '../../components/dateOnly'
import { Pagination, SortHeader, useTable, type Sort } from '../../components/DataTable'
import type { RegisterHeaderRefresh } from '../../components/refresh'
import { useHeaderRefresh, useRefreshableResource, type CompanionResource } from '../../components/refreshFeedback'
import { formatDateTime, formatDay, formatDuration, formatShortDay, formatTime, hospitalToday } from '../../components/time'
import { Alert, Button, IconButton } from '../../components/ui'
import { useResource } from '../../components/useResource'
import { workflowMessage } from '../../sprintWorkflows/http'
import { workingDays, type WorkingHours, type WorkingHoursService } from '../../sprintWorkflows/model'
import { SelectField } from '../../sprintWorkflows/ui'
import { AvailabilityLabel } from '../../staff/FindDoctorPage'
import { dayParts, minutesBetween, shiftColors, shiftDuration, shiftLabels, shiftState, shiftTypes, type Shift, type ShiftService } from '../shifts/model'
import { ShiftStateLabel, ShiftTypeLabel } from '../shifts/ShiftTypeLabel'
import { WeekSchedule } from '../shifts/WeekSchedule'
import { monthStarts, toHours, weeklyComparison, weekStart } from './analysis'

const hours = (value: number) => formatNumber(value) + ' h'
const months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const minutesOf = (shift: Shift) => shiftDuration(shift.startsAt, shift.endsAt) * 60

export function IndividualDoctor({ data, today, busy, hours: service, shifts, doctorId, onSelect, activity, registerHeader }: {
  data: StaffActivity; today: string; busy: boolean; hours: WorkingHoursService; shifts?: ShiftService; doctorId: string; onSelect: (id: string) => void
  activity: CompanionResource; registerHeader?: RegisterHeaderRefresh
}) {
  const doctors = useMemo(() => [...data.doctors].sort((a, b) => a.displayName.localeCompare(b.displayName, 'tr')), [data])
  const doctor = doctors.find(item => item.id === doctorId)
  return <>
    <section className="doctor-focus" aria-label="Selected doctor">
      <SelectField label="Doctor" value={doctor?.id ?? ''} onChange={event => onSelect(event.target.value)}>
        <option value="">Select a doctor</option>{doctors.map(item => <option key={item.id} value={item.id}>{item.displayName}{item.department ? ' · ' + item.department : ''}</option>)}
      </SelectField>
      {doctor && <><div><h2>{doctor.displayName}</h2><p className="muted">{[doctor.specialty, doctor.department ?? noDepartment].filter(Boolean).join(' · ')}</p></div>
        <AvailabilityLabel value={doctor.availability} /></>}
    </section>
    {doctor ? <DoctorAnalysis key={doctor.id} doctor={doctor} data={data} today={today} busy={busy} service={service} shifts={shifts} activity={activity} registerHeader={registerHeader} />
      : <p className="table-empty">Select a doctor to see the schedule, shift history and workload.</p>}
  </>
}

function DoctorAnalysis({ doctor, data, today, busy, service, shifts: shiftService, activity, registerHeader }: {
  doctor: DoctorActivity; data: StaffActivity; today: string; busy: boolean; service: WorkingHoursService; shifts?: ShiftService
  activity: CompanionResource; registerHeader?: RegisterHeaderRefresh
}) {
  // Beş önceki ay, bu ay ve gelecek ay tek istekle okunur; haftalık takvim ve geçmiş aynı kayıtları kullanır.
  const starts = useMemo(() => monthStarts(today, 5, 1), [today])
  const first = starts[0]
  const last = adjacentCalendarDate(starts[starts.length - 1], -1)!
  const loadShifts = useCallback((signal: AbortSignal) => shiftService!.list(signal, { from: first, to: last, physicianId: doctor.id }), [shiftService, first, last, doctor.id])
  const loadHours = useCallback((signal: AbortSignal) => service.list(doctor.id, signal), [service, doctor.id])
  const shiftResource = useResource(shiftService ? loadShifts : null)
  const hoursResource = useRefreshableResource(loadHours, 'Doctor schedule', false, 0, [activity, shiftResource])
  useHeaderRefresh(registerHeader, hoursResource.refresh, hoursResource.loading, hoursResource.refreshing)
  const shifts = shiftResource.lastSuccess?.data
  const comparison = weeklyComparison(doctor, data.doctors)
  const difference = comparison.department ? doctor.weeklyAverageMinutes / comparison.department - 1 : 0
  const bars = [{ key: 'doctor', label: doctor.displayName, value: comparison.doctor, color: 'var(--series-1)' },
    { key: 'department', label: 'Department average', value: comparison.department, color: 'var(--status-maintenance)' },
    { key: 'hospital', label: 'Hospital average', value: comparison.hospital, color: 'var(--status-maintenance)' }]
  const monthly = starts.slice(0, -1).map((start, index) => ({ start, minutes: shifts ? minutesBetween(shifts, start, starts[index + 1]) : 0 }))
  const monthName = (start: string) => months[Number(start.slice(5, 7)) - 1]
  const fullMonth = (start: string) => monthName(start) + ' ' + start.slice(0, 4)
  return <>
    <div className="kpi-grid" aria-busy={busy}>
      <Kpi label="Planned Hours" value={formatNumber(toHours(doctor.scheduledMinutes))} unit="h" detail={formatDay(data.from) + ' – ' + formatDay(data.to)} icon="clock" />
      <Kpi label="Weekly Average" value={formatNumber(toHours(doctor.weeklyAverageMinutes))} unit="h" icon="calendarClock"
        detail={comparison.peers > 1 ? Math.abs(Math.round(difference * 100)) + '% ' + (difference < 0 ? 'below' : 'above') + ' the department average' : 'Only doctor in the department'} />
      <Kpi label="Shifts" value={doctor.shiftCount} detail={doctor.nightShiftCount + ' night, ' + doctor.onCallShiftCount + ' on call'} icon="calendarShift" />
      <Kpi label="Average Shift" value={doctor.averageShiftMinutes === null ? '–' : formatDuration(Math.round(doctor.averageShiftMinutes))} detail="Planned length" icon="clock" />
      <Kpi label="Next Shift" value={doctor.nextDutyAt ? formatShortDay(hospitalToday(doctor.nextDutyAt)) : '–'}
        detail={doctor.nextDutyAt ? 'Starts at ' + formatTime(doctor.nextDutyAt) : 'No shift planned'} icon="arrow" />
    </div>
    {shiftResource.state.status === 'error' && <div className="admin-feedback"><Alert tone="error">Shifts could not be loaded. {workflowMessage(shiftResource.state.error)}</Alert>
      <Button variant="secondary" onClick={shiftResource.retry}>Try again</Button></div>}
    {hoursResource.state.status === 'error' && <Alert tone="warning">Bookable hours could not be loaded. {workflowMessage(hoursResource.state.error)}</Alert>}
    <div className="doctor-analysis">
      <Schedule shifts={shifts} hours={hoursResource.lastSuccess?.data ?? []} today={today} first={first} last={last} />
      <div className="chart-grid-layout" style={{ '--columns': 3 } as CSSProperties}>
        <ChartCard title="Monthly Planned Hours" description="Scheduled shift hours by month"
          table={{ head: ['Month', 'Planned hours'], rows: monthly.map(item => [fullMonth(item.start), toHours(item.minutes)]) }}>
          {() => monthly.some(item => item.minutes) ? <ColumnChart label="Planned hours by month" format={hours} categories={monthly.map(item => monthName(item.start).slice(0, 3))}
            titles={monthly.map(item => fullMonth(item.start))} series={[{ key: 'hours', label: 'Planned hours', color: 'var(--series-1)', values: monthly.map(item => toHours(item.minutes)) }]} />
            : <ChartEmpty>{shifts ? 'No shifts are planned in these months.' : 'Loading shifts…'}</ChartEmpty>}
        </ChartCard>
        <ChartCard title="Department Average Comparison" description="Average weekly planned hours"
          table={{ head: ['Group', 'Hours per week'], rows: bars.map(item => [item.label, toHours(item.value)]) }}>
          {({ expanded }) => bars.some(item => item.value) ? <BarList label="Weekly planned hours compared" expanded={expanded} format={hours} rows={bars.map(item => ({ key: item.key, label: item.label,
            parts: [{ key: 'hours', label: 'Hours per week', color: item.color, value: toHours(item.value) }] }))} /> : <ChartEmpty>No shifts are planned in this period.</ChartEmpty>}
        </ChartCard>
        <ChartCard title="Working Hours Distribution" description="Share of time on duty by weekday and hour"
          table={{ head: ['Day', ...twoHourBlocks], rows: weekdays.map((day, index) => [day, ...doctor.coverage.slice(index * 12, index * 12 + 12).map(value => formatPercent(value * 100))]) }}
          footer={<RampLegend low="Never" high="Always" />}>
          {() => doctor.coverage.some(Boolean) ? <Heatmap label="Share of time on duty by weekday and hour" rows={weekdays} columns={twoHourBlocks} max={100} format={formatPercent}
            values={doctor.coverage.map(value => value * 100)} describe={() => 'On duty'} /> : <ChartEmpty>No shifts are planned in this period.</ChartEmpty>}
        </ChartCard>
      </div>
      {shifts && <ShiftTables shifts={shifts} />}
    </div>
  </>
}

function Schedule({ shifts, hours: ranges, today, first, last }: { shifts?: Shift[]; hours: WorkingHours[]; today: string; first: string; last: string }) {
  const [start, setStart] = useState(() => weekStart(today))
  const [selected, setSelected] = useState(today)
  const days = workingDays.map((weekday, index) => ({ weekday, date: adjacentCalendarDate(start, index)!, bookable: ranges.filter(range => range.day === weekday) }))
  const day = days.find(item => item.date === selected) ?? days[0]
  const parts = dayParts(shifts ?? [], day.date)
  const move = (offset: number) => { setStart(adjacentCalendarDate(start, offset)!); setSelected(adjacentCalendarDate(day.date, offset)!) }
  return <div className="doctor-schedule">
    <section className="chart-card" aria-label="Weekly working schedule">
      <header className="chart-heading"><div><h2>Weekly Working Schedule</h2><p>{formatDay(days[0].date)} – {formatDay(days[6].date)}</p></div>
        <div className="week-controls">
          <IconButton icon="chevronLeft" label="Previous week" disabled={start <= first} onClick={() => move(-7)} />
          <Button variant="tertiary" className="button--compact" onClick={() => { setStart(weekStart(today)); setSelected(today) }}>This week</Button>
          <IconButton icon="chevronRight" label="Next week" disabled={days[6].date >= last} onClick={() => move(7)} />
        </div></header>
      <WeekSchedule days={days} shifts={shifts ?? []} selected={day.date} today={today} onSelect={setSelected} />
      <ul className="chart-legend">{shiftTypes.map(type => <li key={type}><span className="chart-swatch" style={{ '--swatch': shiftColors[type] } as CSSProperties} />{shiftLabels[type]}</li>)}
        <li><span className="chart-swatch week-bookable-swatch" />Bookable hours</li></ul>
    </section>
    <section className="chart-card" aria-label="Daily schedule">
      <header className="chart-heading"><div><h2>Daily Schedule</h2><p>{day.weekday}, {formatDay(day.date)}</p></div></header>
      {shifts ? <ul className="day-entries">
        {parts.map(({ shift, from, to }) => <li key={shift.id}><ShiftTypeLabel type={shift.type} />
          <strong>{formatDateTime(shift.startsAt)} – {formatDateTime(shift.endsAt)}</strong>
          <span className="muted">{formatDuration(to - from)} on this day{minutesOf(shift) !== to - from && ', ' + formatDuration(minutesOf(shift)) + ' in total'}</span>
          {shift.note && <span>{shift.note}</span>}</li>)}
        {!parts.length && <li className="muted">No shift on this day.</li>}
        {day.bookable.map(range => <li key={range.start}><span className="state-label">Bookable hours</span><strong>{range.start} – {range.end}</strong></li>)}
        {!day.bookable.length && <li className="muted">No bookable hours on this day.</li>}
      </ul> : <p className="resource-loading" role="status">Loading shifts…</p>}
    </section>
  </div>
}

type Column = 'startsAt' | 'endsAt' | 'type' | 'duration'
const read = (shift: Shift, column: Column) => column === 'duration' ? minutesOf(shift) : column === 'type' ? shiftLabels[shift.type] : Date.parse(shift[column])
const latest: Sort<Column> = { column: 'startsAt', descending: true }
const earliest: Sort<Column> = { column: 'startsAt', descending: false }

function ShiftTables({ shifts }: { shifts: Shift[] }) {
  const history = useMemo(() => shifts.filter(shift => shiftState(shift) === 'COMPLETED'), [shifts])
  const upcoming = useMemo(() => shifts.filter(shift => shiftState(shift) !== 'COMPLETED'), [shifts])
  return <div className="shift-tables">
    <ShiftTable id="upcoming-shifts" title="Upcoming Shifts" rows={upcoming} sort={earliest} empty="No upcoming shifts." />
    <ShiftTable id="shift-history" title="Shift History" rows={history} sort={latest} empty="No completed shifts in the last months." />
  </div>
}

function ShiftTable({ id, title, rows, sort, empty }: { id: string; title: string; rows: Shift[]; sort: Sort<Column>; empty: string }) {
  const table = useTable(rows, sort, read)
  const header = (column: Column, label: string) => <SortHeader column={column} sort={table.sort} onSort={table.setSort}>{label}</SortHeader>
  return <section className="table-card" aria-labelledby={id}>
    <div className="table-toolbar"><h2 id={id}>{title}</h2><span className="muted">{rows.length}</span></div>
    <div className="table-scroll" role="region" aria-labelledby={id} tabIndex={0}>
      <table className="data-table"><thead><tr>{header('startsAt', 'Start')}{header('endsAt', 'End')}{header('type', 'Type')}{header('duration', 'Duration')}<th scope="col">Status</th></tr></thead>
        <tbody>{table.rows.map(shift => <tr key={shift.id}><td className="nowrap">{formatDateTime(shift.startsAt)}</td><td className="nowrap">{formatDateTime(shift.endsAt)}</td>
          <td><ShiftTypeLabel type={shift.type} /></td><td className="nowrap">{formatDuration(minutesOf(shift))}</td><td><ShiftStateLabel shift={shift} /></td></tr>)}</tbody></table>
      {!rows.length && <p className="table-empty">{empty}</p>}
    </div>
    {rows.length > 10 && <Pagination {...table.pagination} />}
  </section>
}
