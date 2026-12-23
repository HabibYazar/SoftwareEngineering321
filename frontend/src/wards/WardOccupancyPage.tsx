import { t } from '../i18n/language'
import { useCallback, type CSSProperties, type ReactNode } from 'react'
import { bedStates, noDepartment, occupancyTrend, sumBeds, type AnalyticsService, type BedCapacity, type BedCounts } from '../analytics/model'
import { useRangeResource } from '../analytics/useRangeResource'
import { bedCapacityPath, wardOccupancyPath } from '../auth/routing'
import { BedKpis } from '../capacity/BedKpis'
import { useWardFilter } from '../capacity/useWardFilter'
import { ChartCard } from '../components/charts/ChartCard'
import { BarList, ChartEmpty, DonutChart, formatPercent, formatRate, Heatmap, RampLegend } from '../components/charts/Charts'
import { Pagination, SortHeader, useTable, type Sort } from '../components/DataTable'
import type { RegisterHeaderRefresh } from '../components/refresh'
import { formatShortDay } from '../components/time'
import { useResource } from '../components/useResource'
import { Alert } from '../components/ui'
import { FacilityMapView } from '../facility/FacilityMapView'
import { floorTitle, type FacilityService } from '../facility/model'
import type { WardService } from '../sprintWorkflows/model'
import { Resource, WorkflowPage } from '../sprintWorkflows/ui'
import { bedRows, BedTable } from './BedTable'

export function WardOccupancyPage({ service, analytics, facility, demo, registerHeader }: {
  service: WardService | null; analytics?: AnalyticsService; facility?: FacilityService; demo: boolean; registerHeader?: RegisterHeaderRefresh
}) {
  const load = useCallback((signal: AbortSignal) => service!.list(signal), [service])
  // Yatak listesi ve harita, doluluk verisiyle birlikte yenilenir.
  const wards = useResource(service && (demo || analytics) ? load : null)
  const { data, loading, control, notice, revision } = useRangeResource(analytics?.bedCapacity, t('Ward occupancy'), registerHeader, 14, [wards])
  return <WorkflowPage path={wardOccupancyPath} demo={demo} actions={analytics && <>
    {control}<a className="button button--secondary button--compact" href={'#' + bedCapacityPath}>{t('Capacity analysis')}</a>
  </>}>
    {!service ? <Alert>{t('Ward occupancy is unavailable for this sign-in.')}</Alert> : <>
      {notice}
      {data ? <Occupancy data={data} busy={loading} control={control} facility={facility} revision={revision}
        beds={ids => <Resource resource={{ ...wards, state: wards.lastSuccess ?? wards.state }} loading={t('Loading beds…')}>{rows =>
          <BedTable beds={bedRows(rows.filter(ward => ids.has(ward.id)))} />}</Resource>} />
        : demo && <Resource resource={wards} loading={t('Loading beds…')}>{rows => <BedTable beds={bedRows(rows)} />}</Resource>}
    </>}
  </WorkflowPage>
}

const stacked = (items: { id: string; name: string; beds: BedCounts }[]) => items.filter(item => item.beds.total > 0)
  .sort((a, b) => (b.beds.occupancyRate ?? 0) - (a.beds.occupancyRate ?? 0))
  .map(item => ({ key: item.id, label: item.name, detail: t('{0} occupied', formatRate(item.beds.occupancyRate)),
    parts: bedStates.map(({ key, label, color }) => ({ key, label, color, value: item.beds[key] })) }))
const stackedTable = (name: string, items: { name: string; beds: BedCounts }[]) => ({ head: [name, ...bedStates.map(state => t(state.label)), t('Total'), t('Occupancy')],
  rows: items.map(item => [item.name, ...bedStates.map(state => item.beds[state.key]), item.beds.total, formatRate(item.beds.occupancyRate)]) })
const legend = bedStates.map(({ key, label, color }) => ({ key, label, color }))

function Occupancy({ data, busy, control, facility, revision, beds }: {
  data: BedCapacity; busy: boolean; control: ReactNode; facility?: FacilityService; revision: number; beds: (wardIds: Set<string>) => ReactNode
}) {
  const { wards, wardId, setWardId, filtered, filters } = useWardFilter(data)
  const ids = new Set(wards.map(ward => ward.id))
  const totals = filtered ? sumBeds(wards.map(ward => ward.beds)) : data.totals
  const departments = [...new Map(wards.map(ward => [ward.departmentId, ward.department ?? t(noDepartment)])).entries()]
    .map(([id, name]) => ({ id: id ?? 'none', name, beds: sumBeds(wards.filter(ward => ward.departmentId === id).map(ward => ward.beds)) }))
  const rooms = data.rooms.filter(room => ids.has(room.wardId))
  // Süzülmemiş görünümde katların toplamı sunucudan gelir; süzülünce seçilen servislerin odalarından hesaplanır.
  const floors = data.floors.map(floor => ({ id: floor.id ?? 'none', name: floor.name ? floorTitle(floor) : t('Not on the map'),
    beds: filtered ? sumBeds(rooms.filter(room => room.floorId === floor.id).map(room => room.beds)) : floor.beds })).filter(floor => floor.beds.total > 0)
  const trends = wards.map(ward => ({ ward, days: occupancyTrend(data, new Set([ward.id])) })).filter(item => item.ward.beds.total > 0)
  const days = data.trend.map(day => day.date)
  const bars = (title: string, name: string, items: { id: string; name: string; beds: BedCounts }[]) =>
    <ChartCard title={title} description={t('Beds by current status')} legend={legend} filters={filters} table={stackedTable(name, items)}>
      {({ expanded, hidden }) => items.length ? <BarList label={title} expanded={expanded}
        rows={stacked(items).map(row => ({ ...row, parts: row.parts.filter(part => !hidden.has(part.key)) }))} /> : <ChartEmpty>{t('No beds match.')}</ChartEmpty>}
    </ChartCard>

  return <>
    {filters}
    <BedKpis beds={totals} busy={busy} />
    {facility && <section className="card sprint-stack" aria-labelledby="live-map"><h2 id="live-map">{t('Live Hospital Map')}</h2>
      <FacilityMapView service={facility} revision={revision} wardId={wardId} onWardChange={setWardId} /></section>}
    <div className="chart-grid-layout occupancy-charts" aria-busy={busy} style={{ '--columns': 4 } as CSSProperties}>
      {bars(t('Occupancy by Ward'), t('Ward'), wards)}
      {bars(t('Occupancy by Department'), t('Department'), departments)}
      {bars(t('Occupancy by Floor'), t('Floor'), floors)}
      <ChartCard title={t('Bed Status Distribution')} description={t('Share of all beds now')} legend={legend} filters={filters}
        table={{ head: [t('Status'), t('Beds')], rows: bedStates.map(state => [t(state.label), totals[state.key]]) }}>
        {({ hidden, toggle }) => totals.total ? <DonutChart label={t('Beds by status')} unit={t('Beds')} hidden={hidden} onToggle={toggle}
          slices={bedStates.map(({ key, label, color }) => ({ key, label, color, value: totals[key] }))} /> : <ChartEmpty>{t('No beds match.')}</ChartEmpty>}
      </ChartCard>
      <ChartCard title={t('Occupancy Trend by Ward')} description={t('Occupied beds at the end of each day, percent of the ward')} className="chart-full"
        filters={<>{filters}{control}</>} footer={<RampLegend low="0%" high="100%" />}
        table={{ head: [t('Ward'), ...days.map(formatShortDay)], rows: trends.map(({ ward, days: values }) => [ward.name, ...values.map(day => formatRate(day.rate))]) }}>
        {() => trends.length ? <Heatmap label={t('Occupancy rate by ward and day')} rows={trends.map(item => item.ward.name)} columns={days.map(formatShortDay)}
          max={100} format={formatPercent} values={trends.flatMap(item => item.days.map(day => day.rate ?? 0))}
          describe={(row, column) => { const day = trends[row].days[column]; return day.beds ? t('{0} of {1} beds', day.occupied, day.beds) : t('No beds') }} />
          : <ChartEmpty>{t('No beds match.')}</ChartEmpty>}
      </ChartCard>
    </div>
    <RoomTable rooms={rooms.map(room => ({ ...room, ward: data.wards.find(ward => ward.id === room.wardId)?.name ?? '',
      floor: floorTitle(data.floors.find(floor => floor.id === room.floorId) ?? { building: null, name: null }) }))} />
    {beds(ids)}
  </>
}

type RoomRow = BedCapacity['rooms'][number] & { ward: string; floor: string }
type RoomColumn = 'number' | 'ward' | 'floor' | keyof Pick<BedCounts, 'total' | 'available' | 'occupied' | 'cleaning' | 'outOfService'>
const readRoom = (room: RoomRow, column: RoomColumn) => column === 'number' || column === 'ward' || column === 'floor' ? room[column] : room.beds[column]
const mostAvailable: Sort<RoomColumn> = { column: 'available', descending: true }

function RoomTable({ rooms }: { rooms: RoomRow[] }) {
  const table = useTable(rooms, mostAvailable, readRoom)
  return <section className="table-card" aria-labelledby="room-table">
    <div className="table-toolbar"><h2 id="room-table">{t('Room Availability')}</h2>
      <span className="muted">{t('{0} of {1} rooms have an available bed', rooms.filter(room => room.beds.available > 0).length, rooms.length)}</span></div>
    <div className="table-scroll" role="region" aria-labelledby="room-table" tabIndex={0}>
      <table className="data-table"><thead><tr>
        <SortHeader column="number" sort={table.sort} onSort={table.setSort}>{t('Room')}</SortHeader>
        <SortHeader column="ward" sort={table.sort} onSort={table.setSort}>{t('Ward')}</SortHeader>
        <SortHeader column="floor" sort={table.sort} onSort={table.setSort}>{t('Floor')}</SortHeader>
        <SortHeader column="total" align="end" sort={table.sort} onSort={table.setSort}>{t('Beds')}</SortHeader>
        {bedStates.map(state => <SortHeader key={state.key} column={state.key} align="end" sort={table.sort} onSort={table.setSort}>{t(state.label)}</SortHeader>)}
      </tr></thead><tbody>{table.rows.map(room => <tr key={room.id}>
        <th scope="row">{room.number}</th><td>{room.ward}</td><td>{room.floor}</td><td data-align="end">{room.beds.total}</td>
        {bedStates.map(state => <td key={state.key} data-align="end">{room.beds[state.key]}</td>)}
      </tr>)}</tbody></table>
      {!rooms.length && <p className="table-empty" role="status">{t('No rooms are drawn on the hospital map for this selection.')}</p>}
    </div>
    {rooms.length > 10 && <Pagination {...table.pagination} />}
  </section>
}
