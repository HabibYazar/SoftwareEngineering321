import { t } from '../i18n/language'
import type { CSSProperties, ReactNode } from 'react'
import { AlertPanel } from '../analytics/AlertPanel'
import { bedStates, noDepartment, occupancyTrend, sumBeds, type AnalyticsService, type BedCapacity, type BedCounts } from '../analytics/model'
import { useRangeResource } from '../analytics/useRangeResource'
import { bedCapacityPath, wardManagementPath } from '../auth/routing'
import { ChartCard } from '../components/charts/ChartCard'
import { BarList, ChartEmpty, formatNumber, formatPercent, formatRate, LineChart } from '../components/charts/Charts'
import { Pagination, SortHeader, useTable, type Sort } from '../components/DataTable'
import type { RegisterHeaderRefresh } from '../components/refresh'
import { formatDay, formatShortDay } from '../components/time'
import { WorkflowPage } from '../sprintWorkflows/ui'
import { BedKpis } from './BedKpis'
import { useWardFilter } from './useWardFilter'

type Column = 'name' | 'department' | 'total' | 'available' | 'occupied' | 'cleaning' | 'outOfService' | 'rate' | 'average' | 'peak'
interface Row { id: string; name: string; department: string; beds: BedCounts; average: number | null; peak: number | null }

function readColumn(row: Row, column: Column) {
  return column === 'name' || column === 'department' || column === 'average' || column === 'peak' ? row[column]
    : column === 'rate' ? row.beds.occupancyRate : row.beds[column]
}

const byName: Sort<Column> = { column: 'name', descending: false }

export function BedCapacityPage({ analytics, canManage, registerHeader }: {
  analytics?: AnalyticsService; canManage: boolean; registerHeader?: RegisterHeaderRefresh
}) {
  const { data, loading, control, notice } = useRangeResource(analytics?.bedCapacity, t('Bed capacity'), registerHeader, 30)
  return <WorkflowPage path={bedCapacityPath} demo={false} actions={<>
    {analytics && control}
    {canManage && <a className="button button--secondary button--compact" href={'#' + wardManagementPath}>{t('Manage beds')}</a>}
  </>}>
    {notice}
    {data && <Capacity data={data} busy={loading} control={control} />}
  </WorkflowPage>
}

function Capacity({ data, busy, control }: { data: BedCapacity; busy: boolean; control: ReactNode }) {
  const { wards, filtered, filters } = useWardFilter(data)
  const ids = new Set(wards.map(ward => ward.id))
  const totals = filtered ? sumBeds(wards.map(ward => ward.beds)) : data.totals
  const trend = occupancyTrend(data, filtered ? ids : null)
  const alerts = data.alerts.filter(alert => ids.has(alert.wardId)).map(alert => ({ ...alert, subject: alert.wardName }))
  const rows: Row[] = wards.map(ward => {
    const days = occupancyTrend(data, new Set([ward.id])).flatMap(day => day.rate === null ? [] : [day.rate])
    return { id: ward.id, name: ward.name, department: ward.department ?? t(noDepartment), beds: ward.beds,
      average: days.length ? Math.round(10 * days.reduce((sum, value) => sum + value, 0) / days.length) / 10 : null,
      peak: days.length ? Math.max(...days) : null }
  })
  const table = useTable(rows, byName, readColumn)
  const departments = [...new Map(wards.map(ward => [ward.departmentId, ward.department ?? t(noDepartment)])).entries()]
    .map(([id, name]) => ({ id: id ?? 'none', name, beds: sumBeds(wards.filter(ward => ward.departmentId === id).map(ward => ward.beds)) }))
  const available = (items: { id: string; name: string; beds: BedCounts }[]) => [...items]
    .sort((a, b) => b.beds.available - a.beds.available)
    .map(item => ({ key: item.id, label: item.name, detail: t('{0} beds in total', formatNumber(item.beds.total)),
      parts: [{ key: 'available', label: t('Available beds'), color: 'var(--status-available)', value: item.beds.available }] }))
  const availableTable = (name: string, items: { name: string; beds: BedCounts }[]) => ({
    head: [name, t('Available|bed'), t('Total'), t('Occupancy')], rows: items.map(item => [item.name, item.beds.available, item.beds.total, formatRate(item.beds.occupancyRate)]) })

  return <>
    {filters}
    <BedKpis beds={totals} busy={busy} />
    <div className="chart-grid-layout capacity-charts" aria-busy={busy} style={{ '--columns': 4 } as CSSProperties}>
      <ChartCard title={t('Bed Utilization Trend')} description={t('Occupied beds at the end of each day, percent of capacity')} className="chart-wide"
        filters={<>{filters}{control}</>}
        table={{ head: [t('Date'), t('Occupied beds'), t('Beds'), t('Occupancy')], rows: trend.map(day => [formatDay(day.date), day.occupied, day.beds, formatRate(day.rate)]) }}>
        {() => trend.some(day => day.rate !== null) ? <LineChart area label={t('Bed occupancy rate by day')} categories={trend.map(day => formatShortDay(day.date))}
          titles={trend.map(day => formatDay(day.date))} format={formatPercent} max={100}
          series={[{ key: 'rate', label: t('Occupancy'), color: 'var(--series-1)', values: trend.map(day => day.rate) }]} />
          : <ChartEmpty>{t('No beds are recorded for this selection.')}</ChartEmpty>}
      </ChartCard>
      <ChartCard title={t('Available Capacity by Department')} description={t('Beds ready for admission now')} filters={filters} table={availableTable(t('Department'), departments)}>
        {({ expanded }) => departments.length ? <BarList label={t('Available beds by department')} rows={available(departments)} expanded={expanded} />
          : <ChartEmpty>{t('No wards match.')}</ChartEmpty>}
      </ChartCard>
      <ChartCard title={t('Available Capacity by Ward')} description={t('Beds ready for admission now')} filters={filters} table={availableTable(t('Ward'), wards)}>
        {({ expanded }) => wards.length ? <BarList label={t('Available beds by ward')} rows={available(wards)} expanded={expanded} />
          : <ChartEmpty>{t('No wards match.')}</ChartEmpty>}
      </ChartCard>
      <ChartCard title={t('Capacity Alerts')} description={alerts.length ? t('Shortages and delays, most severe first') : t('Current status')}>
        {() => <AlertPanel alerts={alerts} empty={t('No capacity problems.')} />}
      </ChartCard>
    </div>
    <section className="table-card" aria-labelledby="capacity-table">
      <div className="table-toolbar"><h2 id="capacity-table">{t('Capacity by Ward')}</h2>
        <span className="muted">{t('Average and peak cover {0} – {1}', formatDay(data.from), formatDay(data.to))}</span></div>
      <div className="table-scroll" tabIndex={0} role="region" aria-labelledby="capacity-table">
        <table className="data-table"><thead><tr>
          <SortHeader column="name" sort={table.sort} onSort={table.setSort}>{t('Ward')}</SortHeader>
          <SortHeader column="department" sort={table.sort} onSort={table.setSort}>{t('Department')}</SortHeader>
          <SortHeader column="total" align="end" sort={table.sort} onSort={table.setSort}>{t('Beds')}</SortHeader>
          {bedStates.map(state => <SortHeader key={state.key} column={state.key} align="end" sort={table.sort} onSort={table.setSort}>{t(state.label)}</SortHeader>)}
          <SortHeader column="rate" align="end" sort={table.sort} onSort={table.setSort}>{t('Occupancy')}</SortHeader>
          <SortHeader column="average" align="end" sort={table.sort} onSort={table.setSort}>{t('Average')}</SortHeader>
          <SortHeader column="peak" align="end" sort={table.sort} onSort={table.setSort}>{t('Peak')}</SortHeader>
        </tr></thead><tbody>
          {table.rows.map(row => <tr key={row.id}>
            <th scope="row">{row.name}</th><td>{row.department}</td><td data-align="end">{row.beds.total}</td>
            {bedStates.map(state => <td key={state.key} data-align="end">{row.beds[state.key]}</td>)}
            <td data-align="end">{formatRate(row.beds.occupancyRate)}</td><td data-align="end">{formatRate(row.average)}</td>
            <td data-align="end">{formatRate(row.peak)}</td>
          </tr>)}
        </tbody></table>
        {rows.length === 0 && <p className="table-empty">{t('No active wards match these filters.')}</p>}
      </div>
      {rows.length > 10 && <Pagination {...table.pagination} />}
    </section>
  </>
}
