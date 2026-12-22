import type { ReactNode } from 'react'
import { AlertPanel } from '../analytics/AlertPanel'
import { appointmentStatuses, availabilityColors, availabilityLabels, noDepartment, twoHourBlocks, weekdays, type Dashboard } from '../analytics/model'
import { ChartCard, type ChartTable } from '../components/charts/ChartCard'
import { BarList, ChartEmpty, ColumnChart, DonutChart, formatNumber, Heatmap, LineChart, RampLegend, type BarRow, type Series } from '../components/charts/Charts'
import { formatDay, formatShortDay } from '../components/time'

const weekdayNames = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']

const availabilityParts = [
  { key: 'available', label: availabilityLabels.AVAILABLE, color: availabilityColors.AVAILABLE },
  { key: 'busy', label: availabilityLabels.BUSY, color: availabilityColors.BUSY },
  { key: 'onCall', label: availabilityLabels.ON_CALL, color: availabilityColors.ON_CALL },
  { key: 'offDuty', label: availabilityLabels.OFF_DUTY, color: availabilityColors.OFF_DUTY },
] as const
const labStatuses = [
  { key: 'completed', label: 'Completed', color: 'var(--status-completed)' },
  { key: 'pending', label: 'Pending', color: 'var(--status-scheduled)' },
] as const
const resultFlags = [
  { key: 'normal', label: 'Normal', color: 'var(--status-completed)' },
  { key: 'low', label: 'Low', color: 'var(--status-scheduled)' },
  { key: 'high', label: 'High', color: 'var(--status-active)' },
] as const

export const countOf = (value: number, one: string, many = one + 's') => formatNumber(value) + ' ' + (value === 1 ? one : many)
const visible = <T extends { key: string }>(items: readonly T[], hidden: ReadonlySet<string>) => items.filter(item => !hidden.has(item.key))
const some = (series: Series[]) => series.some(line => line.values.some(value => value))
const seriesTable = (dates: string[], series: Series[]): ChartTable => ({
  head: ['Date', ...series.map(line => line.label)],
  rows: dates.map((date, index) => [formatDay(date), ...series.map(line => line.values[index] ?? 0)]),
})

// Rolün izinli olduğu bölümler tek istekte gelir; izin verilmeyen bölümün kartı oluşmaz.
export function overviewCards({ appointments, admissions, staff, laboratory, alerts }: Dashboard, filters: ReactNode): ReactNode[] {
  const own = appointments?.scope === 'OWN'
  const cards: ReactNode[] = []

  if (appointments) cards.push(<ChartCard key="status" title={own ? 'My Appointment Status' : 'Appointment Status'} filters={filters}
    description={countOf(appointments.range.total, 'appointment') + ' in the period'}
    table={{ head: ['Status', 'Appointments'], rows: appointmentStatuses.map(({ key, label }) => [label, appointments.range[key]]) }}>
    {({ hidden, toggle }) => appointments.range.total ? <DonutChart label="Appointments by status" unit="Appointments" hidden={hidden} onToggle={toggle}
      slices={appointmentStatuses.map(status => ({ ...status, value: appointments.range[status.key] }))} /> : <ChartEmpty>No appointments in this period.</ChartEmpty>}
  </ChartCard>)

  if (admissions) {
    const dates = admissions.daily.map(day => day.date)
    const series: Series[] = [
      { key: 'admissions', label: 'Admissions', color: 'var(--series-1)', values: admissions.daily.map(day => day.admissions) },
      { key: 'discharges', label: 'Discharges', color: 'var(--series-2)', values: admissions.daily.map(day => day.discharges) },
    ]
    cards.push(<ChartCard key="flow" title="Patient Flow" filters={filters} legend={series} table={seriesTable(dates, series)}
      description={countOf(admissions.admitted, 'admission') + ', ' + countOf(admissions.discharged, 'discharge')}>
      {({ hidden }) => some(series) ? <LineChart label="Admissions and discharges by day" categories={dates.map(formatShortDay)} titles={dates.map(formatDay)}
        series={visible(series, hidden)} /> : <ChartEmpty>No admissions or discharges in this period.</ChartEmpty>}
    </ChartCard>)
  }

  // Günlük iş hacmi: hasta akışındaki yatış ve taburcu sayıları burada tekrarlanmaz.
  if (appointments) {
    const dates = appointments.daily.map(day => day.date)
    const tests = laboratory && new Map(laboratory.daily.map(day => [day.date, day.pending + day.completed]))
    const series: Series[] = [
      { key: 'appointments', label: own ? 'My appointments' : 'Appointments', color: 'var(--series-1)', values: appointments.daily.map(day => day.total) },
      ...(tests ? [{ key: 'tests', label: 'Laboratory requests', color: 'var(--series-3)', values: dates.map(date => tests.get(date) ?? 0) }] : []),
    ]
    cards.push(<ChartCard key="activity" title={tests ? 'Hospital Activity' : 'Outpatient Activity'} filters={filters}
      description={tests ? 'Outpatient and laboratory volume by day' : 'Appointments by day'} legend={series} table={seriesTable(dates, series)}>
      {({ hidden }) => some(series) ? <LineChart area label="Daily activity" categories={dates.map(formatShortDay)}
        titles={dates.map(formatDay)} series={visible(series, hidden)} /> : <ChartEmpty />}
    </ChartCard>)
  } else if (laboratory) {
    const dates = laboratory.daily.map(day => day.date)
    const series: Series[] = labStatuses.map(status => ({ ...status, values: laboratory.daily.map(day => day[status.key]) }))
    cards.push(<ChartCard key="activity" title="Laboratory Requests" description="By request date and current status" filters={filters}
      legend={series} table={seriesTable(dates, series)}>
      {({ hidden }) => some(series) ? <ColumnChart label="Laboratory requests by day" categories={dates.map(formatShortDay)}
        titles={dates.map(formatDay)} series={visible(series, hidden)} /> : <ChartEmpty>No laboratory requests in this period.</ChartEmpty>}
    </ChartCard>)
  }

  if (appointments && !own) {
    const rows: BarRow[] = appointments.departments.map(item => ({ key: item.departmentId ?? '', label: item.department ?? noDepartment,
      parts: [{ key: 'total', label: 'Appointments', color: 'var(--series-1)', value: item.total }],
      detail: formatNumber(item.completed) + ' completed, ' + formatNumber(item.cancelled) + ' cancelled' }))
    cards.push(<ChartCard key="workload" title="Department Workload" description="Appointments by department" filters={filters}
      table={{ head: ['Department', ...appointmentStatuses.map(status => status.label), 'Total'],
        rows: appointments.departments.map(item => [item.department ?? noDepartment, ...appointmentStatuses.map(({ key }) => item[key]), item.total]) }}>
      {({ expanded }) => rows.length ? <BarList label="Appointments by department" rows={rows} expanded={expanded} />
        : <ChartEmpty>No appointments in this period.</ChartEmpty>}
    </ChartCard>)
  }

  if (staff) {
    const rows: BarRow[] = staff.departments.map(item => ({ key: item.departmentId ?? '', label: item.department ?? noDepartment,
      parts: availabilityParts.map(part => ({ ...part, value: item[part.key] })) }))
    cards.push(<ChartCard key="availability" title="Staff Availability" description="Doctors by department, right now" legend={[...availabilityParts]}
      table={{ head: ['Department', ...availabilityParts.map(part => part.label)], rows: rows.map(row => [row.label, ...row.parts.map(part => part.value)]) }}>
      {({ expanded, hidden }) => rows.length ? <BarList label="Doctor availability by department" expanded={expanded}
        rows={rows.map(row => ({ ...row, parts: visible(row.parts, hidden) }))} /> : <ChartEmpty>No active doctors.</ChartEmpty>}
    </ChartCard>)
    cards.push(<ChartCard key="coverage" title="Physician Shift Coverage" description="Average doctors on duty" filters={filters}
      table={{ head: ['Day', ...twoHourBlocks], rows: weekdays.map((day, index) => [day, ...staff.coverage.slice(index * 12, index * 12 + 12).map(formatNumber)]) }}
      footer={<RampLegend caption="On duty" low="0" high={formatNumber(Math.max(...staff.coverage))} />}>
      {() => staff.coverage.some(Boolean) ? <Heatmap label="Average doctors on duty by weekday and hour" rows={weekdays} columns={twoHourBlocks}
        values={staff.coverage} describe={() => 'Average doctors on duty'}
        title={(row, column) => `${weekdayNames[row]} ${twoHourBlocks[column]}–${twoHourBlocks[(column + 1) % twoHourBlocks.length]}`}
        details={(row, column) => {
          const peak = Math.max(...staff.coverage)
          const value = staff.coverage[row * twoHourBlocks.length + column]
          return peak ? [{ label: 'Of the weekly peak', value: Math.round(100 * value / peak) + '%' }] : []
        }} /> : <ChartEmpty>No shifts are planned in this period.</ChartEmpty>}
    </ChartCard>)
  }

  if (laboratory) {
    const total = laboratory.pending + laboratory.completed
    cards.push(<ChartCard key="laboratory" title="Laboratory Test Status" description={countOf(total, 'request') + ' in the period'} filters={filters}
      table={{ head: ['Status', 'Requests'], rows: labStatuses.map(({ key, label }) => [label, laboratory[key]]) }}>
      {({ hidden, toggle }) => total ? <DonutChart label="Laboratory requests by status" unit="Requests" hidden={hidden} onToggle={toggle}
        slices={labStatuses.map(status => ({ ...status, value: laboratory[status.key] }))} /> : <ChartEmpty>No laboratory requests in this period.</ChartEmpty>}
    </ChartCard>)
    if (!staff) {
      const results = resultFlags.reduce((sum, { key }) => sum + laboratory.flags[key], 0)
      cards.push(<ChartCard key="flags" title="Result Flags" description="Completed results against the reference range" filters={filters}
        table={{ head: ['Flag', 'Results'], rows: resultFlags.map(({ key, label }) => [label, laboratory.flags[key]]) }}>
        {({ hidden, toggle }) => results ? <DonutChart label="Laboratory results by flag" unit="Results" hidden={hidden} onToggle={toggle}
          slices={resultFlags.map(flag => ({ ...flag, value: laboratory.flags[flag.key] }))} /> : <ChartEmpty>No completed results in this period.</ChartEmpty>}
      </ChartCard>)
    }
  }

  cards.push(<ChartCard key="alerts" title="Operational Alerts" description={alerts.length ? countOf(alerts.length, 'open alert') : 'Current status'}>
    {() => <AlertPanel alerts={alerts} empty="No open alerts." />}
  </ChartCard>)
  return cards
}
