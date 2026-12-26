import { t } from '../i18n/language'
import type { ReactNode } from 'react'
import { AlertPanel } from '../analytics/AlertPanel'
import { appointmentStatuses, availabilityColors, availabilityLabels, byWorkload, noDepartment, twoHourBlocks, weekdays, type Dashboard } from '../analytics/model'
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

export const countOf = (value: number, one: string, many = one + 's') => formatNumber(value) + ' ' + t(value === 1 ? one : many)
const visible = <T extends { key: string }>(items: readonly T[], hidden: ReadonlySet<string>) => items.filter(item => !hidden.has(item.key))
const some = (series: Series[]) => series.some(line => line.values.some(value => value))
const seriesTable = (dates: string[], series: Series[]): ChartTable => ({
  head: [t('Date'), ...series.map(line => line.label)],
  rows: dates.map((date, index) => [formatDay(date), ...series.map(line => line.values[index] ?? 0)]),
})

// Rolün izinli olduğu bölümler tek istekte gelir; izin verilmeyen bölümün kartı oluşmaz.
export function overviewCards({ appointments, admissions, staff, laboratory, alerts }: Dashboard, filters: ReactNode): ReactNode[] {
  const own = appointments?.scope === 'OWN'
  const cards: ReactNode[] = []

  if (appointments) cards.push(<ChartCard key="status" title={own ? t('My Appointment Status') : t('Appointment Status')} filters={filters}
    description={t('{0} in the period', countOf(appointments.range.total, 'appointment'))}
    table={{ head: [t('Status'), t('Appointments')], rows: appointmentStatuses.map(({ key, label }) => [t(label), appointments.range[key]]) }}>
    {({ hidden, toggle }) => appointments.range.total ? <DonutChart label={t('Appointments by status')} unit={t('Appointments')} hidden={hidden} onToggle={toggle}
      slices={appointmentStatuses.map(status => ({ ...status, value: appointments.range[status.key] }))} /> : <ChartEmpty>{t('No appointments in this period.')}</ChartEmpty>}
  </ChartCard>)

  if (admissions) {
    const dates = admissions.daily.map(day => day.date)
    const series: Series[] = [
      { key: 'admissions', label: t('Admissions'), color: 'var(--series-1)', values: admissions.daily.map(day => day.admissions) },
      { key: 'discharges', label: t('Discharges'), color: 'var(--series-2)', values: admissions.daily.map(day => day.discharges) },
    ]
    cards.push(<ChartCard key="flow" title={t('Patient Flow')} filters={filters} legend={series} table={seriesTable(dates, series)}
      description={countOf(admissions.admitted, 'admission') + ', ' + countOf(admissions.discharged, 'discharge')}>
      {({ hidden }) => some(series) ? <LineChart label={t('Admissions and discharges by day')} categories={dates.map(formatShortDay)} titles={dates.map(formatDay)}
        series={visible(series, hidden)} /> : <ChartEmpty>{t('No admissions or discharges in this period.')}</ChartEmpty>}
    </ChartCard>)
  }

  // Günlük iş hacmi: hasta akışındaki yatış ve taburcu sayıları burada tekrarlanmaz.
  if (appointments) {
    const dates = appointments.daily.map(day => day.date)
    const tests = laboratory && new Map(laboratory.daily.map(day => [day.date, day.pending + day.completed]))
    const series: Series[] = [
      { key: 'appointments', label: own ? t('My appointments') : t('Appointments'), color: 'var(--series-1)', values: appointments.daily.map(day => day.total) },
      ...(tests ? [{ key: 'tests', label: t('Laboratory requests'), color: 'var(--series-3)', values: dates.map(date => tests.get(date) ?? 0) }] : []),
    ]
    cards.push(<ChartCard key="activity" title={tests ? t('Hospital Activity') : t('Outpatient Activity')} filters={filters}
      description={tests ? t('Outpatient and laboratory volume by day') : t('Appointments by day')} legend={series} table={seriesTable(dates, series)}>
      {({ hidden }) => some(series) ? <LineChart area label={t('Daily activity')} categories={dates.map(formatShortDay)}
        titles={dates.map(formatDay)} series={visible(series, hidden)} /> : <ChartEmpty />}
    </ChartCard>)
  } else if (laboratory) {
    const dates = laboratory.daily.map(day => day.date)
    const series: Series[] = labStatuses.map(status => ({ ...status, values: laboratory.daily.map(day => day[status.key]) }))
    cards.push(<ChartCard key="activity" title={t('Laboratory Requests')} description={t('By request date and current status')} filters={filters}
      legend={series} table={seriesTable(dates, series)}>
      {({ hidden }) => some(series) ? <ColumnChart label={t('Laboratory requests by day')} categories={dates.map(formatShortDay)}
        titles={dates.map(formatDay)} series={visible(series, hidden)} /> : <ChartEmpty>{t('No laboratory requests in this period.')}</ChartEmpty>}
    </ChartCard>)
  }

  if (appointments && !own) {
    const departments = byWorkload(appointments.departments)
    const rows: BarRow[] = departments.map(item => ({ key: item.departmentId ?? '', label: item.department ?? t(noDepartment),
      parts: [{ key: 'total', label: t('Appointments'), color: 'var(--series-1)', value: item.total }],
      detail: t('{0} completed, {1} cancelled', formatNumber(item.completed), formatNumber(item.cancelled)) }))
    cards.push(<ChartCard key="workload" title={t('Department Workload')} description={t('Appointments by department')} filters={filters}
      table={{ head: [t('Department'), ...appointmentStatuses.map(status => t(status.label)), t('Total')],
        rows: departments.map(item => [item.department ?? t(noDepartment), ...appointmentStatuses.map(({ key }) => item[key]), item.total]) }}>
      {({ expanded }) => rows.length ? <BarList label={t('Appointments by department')} rows={rows} expanded={expanded} />
        : <ChartEmpty>{t('No appointments in this period.')}</ChartEmpty>}
    </ChartCard>)
  }

  if (staff) {
    const rows: BarRow[] = staff.departments.map(item => ({ key: item.departmentId ?? '', label: item.department ?? t(noDepartment),
      parts: availabilityParts.map(part => ({ ...part, value: item[part.key] })) }))
    cards.push(<ChartCard key="availability" title={t('Staff Availability')} description={t('Doctors by department, right now')} legend={[...availabilityParts]}
      table={{ head: [t('Department'), ...availabilityParts.map(part => part.label)], rows: rows.map(row => [row.label, ...row.parts.map(part => part.value)]) }}>
      {({ expanded, hidden }) => rows.length ? <BarList label={t('Doctor availability by department')} expanded={expanded}
        rows={rows.map(row => ({ ...row, parts: visible(row.parts, hidden) }))} /> : <ChartEmpty>{t('No active doctors.')}</ChartEmpty>}
    </ChartCard>)
    cards.push(<ChartCard key="coverage" title={t('Physician Shift Coverage')} description={t('Average doctors on duty')} filters={filters}
      table={{ head: [t('Day|calendar'), ...twoHourBlocks], rows: weekdays.map((day, index) => [t(day), ...staff.coverage.slice(index * 12, index * 12 + 12).map(formatNumber)]) }}
      footer={<RampLegend caption={t('On duty')} low="0" high={formatNumber(Math.max(...staff.coverage))} />}>
      {() => staff.coverage.some(Boolean) ? <Heatmap label={t('Average doctors on duty by weekday and hour')} rows={weekdays.map(day => t(day))} columns={twoHourBlocks}
        values={staff.coverage} describe={() => t('Average doctors on duty')}
        title={(row, column) => `${t(weekdayNames[row])} ${twoHourBlocks[column]}–${twoHourBlocks[(column + 1) % twoHourBlocks.length]}`}
        details={(row, column) => {
          const peak = Math.max(...staff.coverage)
          const value = staff.coverage[row * twoHourBlocks.length + column]
          return peak ? [{ label: t('Of the weekly peak'), value: t('{0}%', Math.round(100 * value / peak)) }] : []
        }} /> : <ChartEmpty>{t('No shifts are planned in this period.')}</ChartEmpty>}
    </ChartCard>)
  }

  if (laboratory) {
    const total = laboratory.pending + laboratory.completed
    cards.push(<ChartCard key="laboratory" title={t('Laboratory Test Status')} description={t('{0} in the period', countOf(total, 'request'))} filters={filters}
      table={{ head: [t('Status'), t('Requests')], rows: labStatuses.map(({ key, label }) => [t(label), laboratory[key]]) }}>
      {({ hidden, toggle }) => total ? <DonutChart label={t('Laboratory requests by status')} unit={t('Requests')} hidden={hidden} onToggle={toggle}
        slices={labStatuses.map(status => ({ ...status, value: laboratory[status.key] }))} /> : <ChartEmpty>{t('No laboratory requests in this period.')}</ChartEmpty>}
    </ChartCard>)
    if (!staff) {
      const results = resultFlags.reduce((sum, { key }) => sum + laboratory.flags[key], 0)
      cards.push(<ChartCard key="flags" title={t('Result Flags')} description={t('Completed results against the reference range')} filters={filters}
        table={{ head: [t('Flag'), t('Results')], rows: resultFlags.map(({ key, label }) => [t(label), laboratory.flags[key]]) }}>
        {({ hidden, toggle }) => results ? <DonutChart label={t('Laboratory results by flag')} unit={t('Results')} hidden={hidden} onToggle={toggle}
          slices={resultFlags.map(flag => ({ ...flag, value: laboratory.flags[flag.key] }))} /> : <ChartEmpty>{t('No completed results in this period.')}</ChartEmpty>}
      </ChartCard>)
    }
  }

  cards.push(<ChartCard key="alerts" title={t('Operational Alerts')} description={alerts.length ? countOf(alerts.length, 'open alert') : t('Current status')}>
    {() => <AlertPanel alerts={alerts} empty={t('No open alerts.')} />}
  </ChartCard>)
  return cards
}
