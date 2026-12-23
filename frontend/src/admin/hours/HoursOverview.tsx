import { t } from '../../i18n/language'
import type { CSSProperties, ReactNode } from 'react'
import { availabilityLabels, byDay, combinedCoverage, groupDoctors, noDepartment, twoHourBlocks, weekdays, type DoctorActivity, type StaffActivity } from '../../analytics/model'
import { ChartCard, Kpi } from '../../components/charts/ChartCard'
import { BarList, BoxPlot, ChartEmpty, ColumnChart, formatNumber, Heatmap, LineChart, RampLegend, Sparkline, type BoxRow } from '../../components/charts/Charts'
import { fiveNumbers, histogram } from '../../components/charts/scale'
import { Pagination, SortHeader, useTable, type Sort } from '../../components/DataTable'
import { formatDay, formatDuration, formatShortDay } from '../../components/time'
import { AvailabilityLabel } from '../../staff/FindDoctorPage'
import { average, toHours, trend } from './analysis'

const hours = (value: number) => t('{0} h', formatNumber(value))
const noShifts = () => <ChartEmpty>{t('No shifts are planned in this period.')}</ChartEmpty>

export function HoursOverview({ doctors, data, busy, filters }: { doctors: DoctorActivity[]; data: StaffActivity; busy: boolean; filters: ReactNode }) {
  const daily = byDay(doctors, 'dailyMinutes', data.dates.length)
  const total = daily.reduce((sum, value) => sum + value, 0)
  const scheduled = doctors.filter(doctor => doctor.shiftCount > 0)
  const shifts = doctors.flatMap(doctor => doctor.shiftMinutes)
  const nights = doctors.reduce((sum, doctor) => sum + doctor.nightShiftCount, 0)
  const departments = groupDoctors(doctors, doctor => doctor.department ?? t(noDepartment))
    .map(({ label, members }) => ({ label, members, minutes: members.reduce((sum, doctor) => sum + doctor.scheduledMinutes, 0) }))
    .sort((a, b) => b.minutes - a.minutes)
  const series = trend(data.dates, daily)
  const line = series.minutes.map(toHours)
  const spread: BoxRow[] = departments.flatMap(({ label, members }) => {
    const stats = fiveNumbers(members.map(doctor => toHours(doctor.weeklyAverageMinutes)))
    return stats ? [{ key: label, label, stats, count: members.length }] : []
  })
  const bins = histogram(shifts.map(minutes => minutes / 60), 4)
  const binLabels = bins.map(bin => t('{0} h', bin.from + '–' + bin.to))
  const coverage = combinedCoverage(doctors)
  const some = total > 0
  return <>
    <div className="kpi-grid" aria-busy={busy}>
      <Kpi label={t('Total Planned Hours')} value={formatNumber(Math.round(total / 60))} unit={t('h')} detail={formatDay(data.from) + ' – ' + formatDay(data.to)} icon="clock" />
      <Kpi label={t('Average per Doctor')} value={formatNumber(toHours(average(doctors.map(doctor => doctor.weeklyAverageMinutes))))} unit={t('h per week')}
        detail={t('Across {0} doctors', doctors.length)} aside={<Sparkline values={line} label={t('Planned hours over the period')} />} />
      <Kpi label={t('Shifts')} value={formatNumber(shifts.length)} detail={t('{0} night shifts', formatNumber(nights))} icon="calendarShift" />
      <Kpi label={t('Longest Shift')} value={shifts.length ? formatDuration(Math.max(...shifts)) : '–'} detail={t('{0} over 24 hours', formatNumber(shifts.filter(minutes => minutes > 1440).length))} icon="warning" />
      <Kpi label={t('Doctors Without Shifts')} value={doctors.length - scheduled.length} detail={t('No duty planned in the period')} icon="stethoscope" />
    </div>
    <div className="chart-grid-layout hours-charts" aria-busy={busy} style={{ '--columns': 3 } as CSSProperties}>
      <ChartCard title={t('Planned Hours by Department')} description={t('Total scheduled shift hours')} filters={filters}
        table={{ head: [t('Department'), t('Planned hours'), t('Doctors')], rows: departments.map(item => [item.label, toHours(item.minutes), item.members.length]) }}>
        {({ expanded }) => some ? <BarList label={t('Planned hours by department')} expanded={expanded} format={hours} rows={departments.map(item => ({ key: item.label, label: item.label,
          detail: t('{0} doctors', item.members.length), parts: [{ key: 'hours', label: t('Planned hours'), color: 'var(--series-1)', value: toHours(item.minutes) }] }))} /> : noShifts()}
      </ChartCard>
      <ChartCard title={t('Planned Hours Trend')} description={series.unit === 'day' ? t('Scheduled hours by day') : t('Scheduled hours by week, starting Monday')} filters={filters}
        table={{ head: [series.unit === 'day' ? t('Date') : t('Week of'), t('Planned hours')], rows: series.dates.map((date, index) => [formatDay(date), line[index]]) }}>
        {() => some ? <LineChart area label={t('Planned hours over time')} categories={series.dates.map(formatShortDay)} format={hours}
          titles={series.dates.map(date => (series.unit === 'week' ? t('Week of {0}', formatDay(date)) : '' + formatDay(date)))}
          series={[{ key: 'hours', label: t('Planned hours'), color: 'var(--series-1)', values: line }]} /> : noShifts()}
      </ChartCard>
      <ChartCard title={t('Weekly Hours Distribution')} description={t('Average weekly hours per doctor: range, quartiles and median')} filters={filters}
        table={{ head: [t('Department'), t('Minimum'), t('Lower quartile'), t('Median'), t('Upper quartile'), t('Maximum'), t('Doctors')],
          rows: spread.map(({ label, stats, count }) => [label, ...[stats.min, stats.q1, stats.median, stats.q3, stats.max].map(formatNumber), count]) }}>
        {({ expanded }) => some ? <BoxPlot label={t('Average weekly hours by department')} rows={expanded ? spread : spread.slice(0, 7)} format={hours} /> : noShifts()}
      </ChartCard>
      <ChartCard title={t('Daily Schedule Coverage')} description={t('Average doctors on duty by weekday and hour')} className="chart-wide" filters={filters}
        table={{ head: [t('Day|calendar'), ...twoHourBlocks], rows: weekdays.map((day, index) => [t(day), ...coverage.slice(index * 12, index * 12 + 12).map(formatNumber)]) }}
        footer={<RampLegend low={t('None')} high={t('{0} doctors', formatNumber(Math.max(0, ...coverage)))} />}>
        {() => coverage.some(Boolean) ? <Heatmap label={t('Average doctors on duty by weekday and hour')} rows={weekdays.map(day => t(day))} columns={twoHourBlocks} values={coverage}
          describe={() => t('Average on duty')} /> : noShifts()}
      </ChartCard>
      <ChartCard title={t('Shift Duration')} description={t('Number of shifts by length')} filters={filters}
        table={{ head: [t('Duration'), t('Shifts')], rows: bins.map((bin, index) => [binLabels[index], bin.count]) }}>
        {() => bins.length ? <ColumnChart label={t('Shifts by duration')} categories={bins.map(bin => String(bin.from))} titles={binLabels}
          series={[{ key: 'shifts', label: t('Shifts'), color: 'var(--series-1)', values: bins.map(bin => bin.count) }]} /> : noShifts()}
      </ChartCard>
    </div>
  </>
}

type Column = 'displayName' | 'department' | 'specialty' | 'scheduledMinutes' | 'weeklyAverageMinutes' | 'shiftCount' | 'averageShiftMinutes' | 'nightShiftCount' | 'availability'
const columns: [Column, string, 'end'?][] = [['displayName', 'Doctor Name'], ['department', 'Department'], ['specialty', 'Specialty'], ['scheduledMinutes', 'Total Scheduled Hours', 'end'],
  ['weeklyAverageMinutes', 'Weekly Working Hours', 'end'], ['shiftCount', 'Shift Count', 'end'], ['averageShiftMinutes', 'Average Shift Duration', 'end'],
  ['nightShiftCount', 'Night Shifts', 'end'], ['availability', 'Availability']]
const read = (doctor: DoctorActivity, column: Column) => column === 'availability' ? t(availabilityLabels[doctor.availability]) : doctor[column]
const busiest: Sort<Column> = { column: 'scheduledMinutes', descending: true }

export function DoctorComparison({ doctors, total, onOpen }: { doctors: DoctorActivity[]; total: number; onOpen: (id: string) => void }) {
  const table = useTable(doctors, busiest, read)
  return <section className="table-card" aria-labelledby="doctor-comparison">
    <div className="table-toolbar"><h2 id="doctor-comparison">{t('Doctor Comparison')}</h2><span className="muted" role="status">{t('{0} of {1}', doctors.length, total)}</span></div>
    <div className="table-scroll" role="region" aria-labelledby="doctor-comparison" tabIndex={0}>
      <table className="data-table comparison-table"><thead><tr>{columns.map(([column, label, align]) =>
        <SortHeader key={column} column={column} align={align} sort={table.sort} onSort={table.setSort}>{t(label)}</SortHeader>)}</tr></thead>
        <tbody>{table.rows.map(doctor => <tr key={doctor.id}>
          <th scope="row"><button type="button" className="link-button" title={t('Open individual analysis')} onClick={() => onOpen(doctor.id)}>{doctor.displayName}</button></th>
          <td>{doctor.department ?? '–'}</td><td>{doctor.specialty ?? '–'}</td>
          <td data-align="end">{hours(toHours(doctor.scheduledMinutes))}</td><td data-align="end">{hours(toHours(doctor.weeklyAverageMinutes))}</td>
          <td data-align="end">{doctor.shiftCount}</td><td data-align="end">{doctor.averageShiftMinutes === null ? '–' : hours(toHours(doctor.averageShiftMinutes))}</td>
          <td data-align="end">{doctor.nightShiftCount}</td><td><AvailabilityLabel value={doctor.availability} /></td>
        </tr>)}</tbody></table>
      {!doctors.length && <p className="table-empty">{t('No doctors match these filters.')}</p>}
    </div>
    {doctors.length > 10 && <Pagination {...table.pagination} />}
  </section>
}
