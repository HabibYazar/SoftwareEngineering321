import { bedStates, type BedCounts } from '../analytics/model'
import { Kpi } from '../components/charts/ChartCard'
import { formatNumber, formatRate } from '../components/charts/Charts'
import type { IconName } from '../components/ui'

const icons: Record<typeof bedStates[number]['key'], IconName> = { occupied: 'staff', cleaning: 'broom', available: 'check', outOfService: 'wrench' }

// Yatak kapasitesi ve servis doluluğu aynı sayıları aynı kartlarla gösterir.
export function BedKpis({ beds, busy }: { beds: BedCounts; busy?: boolean }) {
  return <div className="kpi-grid" aria-busy={busy}>
    <Kpi label="Total Beds" value={formatNumber(beds.total)} detail="In active wards" icon="bed" />
    {bedStates.map(({ key, label, color }) => <Kpi key={key} label={label} value={formatNumber(beds[key])} status={color} icon={icons[key]}
      detail={beds.total ? Math.round(100 * beds[key] / beds.total) + '% of beds' : undefined} />)}
    <Kpi label="Occupancy Rate" value={formatRate(beds.occupancyRate)} detail="Occupied ÷ total beds" icon="bedGrid" />
  </div>
}
