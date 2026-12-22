import type { CSSProperties, ReactNode } from 'react'
import { availabilityLabels, byDay, combinedCoverage, groupDoctors, noDepartment, twoHourBlocks, weekdays, type DoctorActivity, type StaffActivity } from '../../analytics/model'
import { ChartCard, Kpi } from '../../components/charts/ChartCard'
import { BarList, BoxPlot, ChartEmpty, ColumnChart, formatNumber, Heatmap, LineChart, RampLegend, Sparkline, type BoxRow } from '../../components/charts/Charts'
import { fiveNumbers, histogram } from '../../components/charts/scale'
import { Pagination, SortHeader, useTable, type Sort } from '../../components/DataTable'
import { formatDay, formatDuration, formatShortDay } from '../../components/time'
import { AvailabilityLabel } from '../../staff/FindDoctorPage'
import { average, toHours, trend } from './analysis'

const hours = (value: number) => formatNumber(value) + ' h'
const noShifts = <ChartEmpty>No shifts are planned in this period.</ChartEmpty>

export function HoursOverview({ doctors, data, busy, filters }: { doctors: DoctorActivity[]; data: StaffActivity; busy: boolean; filters: ReactNode }) {
  const daily = byDay(doctors, 'dailyMinutes', data.dates.length)
  const total = daily.reduce((sum, value) => sum + value, 0)
  const scheduled = doctors.filter(doctor => doctor.shiftCount > 0)
  const shifts = doctors.flatMap(doctor => doctor.shiftMinutes)
  const nights = doctors.reduce((sum, doctor) => sum + doctor.nightShiftCount, 0)
  const departments = groupDoctors(doctors, doctor => doctor.department ?? noDepartment)
    .map(({ label, members }) => ({ label, members, minutes: members.reduce((sum, doctor) => sum + doctor.scheduledMinutes, 0) }))
    .sort((a, b) => b.minutes - a.minutes)
  const series = trend(data.dates, daily)
  const line = series.minutes.map(toHours)
  const spread: BoxRow[] = departments.flatMap(({ label, members }) => {
    const stats = fiveNumbers(members.map(doctor => toHours(doctor.weeklyAverageMinutes)))
    return stats ? [{ key: label, label, stats, count: members.length }] : []
  })
  const bins = histogram(shifts.map(minutes => minutes / 60), 4)
  const binLabels = bins.map(bin => bin.from + '–' + bin.to + ' h')
  const coverage = combinedCoverage(doctors)
  const some = total > 0
  return <>
    <div className="kpi-grid" aria-busy={busy}>
      <Kpi label="Total Planned Hours" value={formatNumber(Math.round(total / 60))} unit="h" detail={formatDay(data.from) + ' – ' + formatDay(data.to)} icon="clock" />
      <Kpi label="Average per Doctor" value={formatNumber(toHours(average(doctors.map(doctor => doctor.weeklyAverageMinutes))))} unit="h per week"
        detail={'Across ' + doctors.length + ' doctors'} aside={<Sparkline values={line} label="Planned hours over the period" />} />
      <Kpi label="Shifts" value={formatNumber(shifts.length)} detail={formatNumber(nights) + ' night shifts'} icon="calendarShift" />
      <Kpi label="Longest Shift" value={shifts.length ? formatDuration(Math.max(...shifts)) : '–'} detail={formatNumber(shifts.filter(minutes => minutes > 1440).length) + ' over 24 hours'} icon="warning" />
      <Kpi label="Doctors Without Shifts" value={doctors.length - scheduled.length} detail="No duty planned in the period" icon="stethoscope" />
    </div>
    <div className="chart-grid-layout hours-charts" aria-busy={busy} style={{ '--columns': 3 } as CSSProperties}>
      <ChartCard title="Planned Hours by Department" description="Total scheduled shift hours" filters={filters}
        table={{ head: ['Department', 'Planned hours', 'Doctors'], rows: departments.map(item => [item.label, toHours(item.minutes), item.members.length]) }}>
        {({ expanded }) => some ? <BarList label="Planned hours by department" expanded={expanded} format={hours} rows={departments.map(item => ({ key: item.label, label: item.label,
          detail: item.members.length + ' doctors', parts: [{ key: 'hours', label: 'Planned hours', color: 'var(--series-1)', value: toHours(item.minutes) }] }))} /> : noShifts}
      </ChartCard>
      <ChartCard title="Planned Hours Trend" description={series.unit === 'day' ? 'Scheduled hours by day' : 'Scheduled hours by week, starting Monday'} filters={filters}
        table={{ head: [series.unit === 'day' ? 'Date' : 'Week of', 'Planned hours'], rows: series.dates.map((date, index) => [formatDay(date), line[index]]) }}>
        {() => some ? <LineChart area label="Planned hours over time" categories={series.dates.map(formatShortDay)} format={hours}
          titles={series.dates.map(date => (series.unit === 'week' ? 'Week of ' : '') + formatDay(date))}
          series={[{ key: 'hours', label: 'Planned hours', color: 'var(--series-1)', values: line }]} /> : noShifts}
      </ChartCard>
      <ChartCard title="Weekly Hours Distribution" description="Average weekly hours per doctor: range, quartiles and median" filters={filters}
        table={{ head: ['Department', 'Minimum', 'Lower quartile', 'Median', 'Upper quartile', 'Maximum', 'Doctors'],
          rows: spread.map(({ label, stats, count }) => [label, ...[stats.min, stats.q1, stats.median, stats.q3, stats.max].map(formatNumber), count]) }}>
        {({ expanded }) => some ? <BoxPlot label="Average weekly hours by department" rows={expanded ? spread : spread.slice(0, 7)} format={hours} /> : noShifts}
      </ChartCard>
      <ChartCard title="Daily Schedule Coverage" description="Average doctors on duty by weekday and hour" className="chart-wide" filters={filters}
        table={{ head: ['Day', ...twoHourBlocks], rows: weekdays.map((day, index) => [day, ...coverage.slice(index * 12, index * 12 + 12).map(formatNumber)]) }}
        footer={<RampLegend low="None" high={formatNumber(Math.max(0, ...coverage)) + ' doctors'} />}>
        {() => coverage.some(Boolean) ? <Heatmap label="Average doctors on duty by weekday and hour" rows={weekdays} columns={twoHourBlocks} values={coverage}
          describe={() => 'Average on duty'} /> : noShifts}
      </ChartCard>
      <ChartCard title="Shift Duration" description="Number of shifts by length" filters={filters}
        table={{ head: ['Duration', 'Shifts'], rows: bins.map((bin, index) => [binLabels[index], bin.count]) }}>
        {() => bins.length ? <ColumnChart label="Shifts by duration" categories={bins.map(bin => String(bin.from))} titles={binLabels}
          series={[{ key: 'shifts', label: 'Shifts', color: 'var(--series-1)', values: bins.map(bin => bin.count) }]} /> : noShifts}
      </ChartCard>
    </div>
  </>
}

type Column = 'displayName' | 'department' | 'specialty' | 'scheduledMinutes' | 'weeklyAverageMinutes' | 'shiftCount' | 'averageShiftMinutes' | 'nightShiftCount' | 'availability'
const columns: [Column, string, 'end'?][] = [['displayName', 'Doctor Name'], ['department', 'Department'], ['specialty', 'Specialty'], ['scheduledMinutes', 'Total Scheduled Hours', 'end'],
  ['weeklyAverageMinutes', 'Weekly Working Hours', 'end'], ['shiftCount', 'Shift Count', 'end'], ['averageShiftMinutes', 'Average Shift Duration', 'end'],
  ['nightShiftCount', 'Night Shifts', 'end'], ['availability', 'Availability']]
const read = (doctor: DoctorActivity, column: Column) => column === 'availability' ? availabilityLabels[doctor.availability] : doctor[column]
const busiest: Sort<Column> = { column: 'scheduledMinutes', descending: true }

export function DoctorComparison({ doctors, total, onOpen }: { doctors: DoctorActivity[]; total: number; onOpen: (id: string) => void }) {
  const table = useTable(doctors, busiest, read)
  return <section className="table-card" aria-labelledby="doctor-comparison">
    <div className="table-toolbar"><h2 id="doctor-comparison">Doctor Comparison</h2><span className="muted" role="status">{doctors.length} of {total}</span></div>
    <div className="table-scroll" role="region" aria-labelledby="doctor-comparison" tabIndex={0}>
      <table className="data-table comparison-table"><thead><tr>{columns.map(([column, label, align]) =>
        <SortHeader key={column} column={column} align={align} sort={table.sort} onSort={table.setSort}>{label}</SortHeader>)}</tr></thead>
        <tbody>{table.rows.map(doctor => <tr key={doctor.id}>
          <th scope="row"><button type="button" className="link-button" title="Open individual analysis" onClick={() => onOpen(doctor.id)}>{doctor.displayName}</button></th>
          <td>{doctor.department ?? '–'}</td><td>{doctor.specialty ?? '–'}</td>
          <td data-align="end">{hours(toHours(doctor.scheduledMinutes))}</td><td data-align="end">{hours(toHours(doctor.weeklyAverageMinutes))}</td>
          <td data-align="end">{doctor.shiftCount}</td><td data-align="end">{doctor.averageShiftMinutes === null ? '–' : hours(toHours(doctor.averageShiftMinutes))}</td>
          <td data-align="end">{doctor.nightShiftCount}</td><td><AvailabilityLabel value={doctor.availability} /></td>
        </tr>)}</tbody></table>
      {!doctors.length && <p className="table-empty">No doctors match these filters.</p>}
    </div>
    {doctors.length > 10 && <Pagination {...table.pagination} />}
  </section>
}
