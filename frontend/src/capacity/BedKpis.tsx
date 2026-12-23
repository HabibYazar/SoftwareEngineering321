import { t } from '../i18n/language'
import { bedStates, type BedCounts } from '../analytics/model'
import { Kpi } from '../components/charts/ChartCard'
import { formatNumber, formatRate } from '../components/charts/Charts'
import type { IconName } from '../components/ui'

const icons: Record<typeof bedStates[number]['key'], IconName> = { occupied: 'staff', cleaning: 'broom', available: 'check', outOfService: 'wrench' }

// Yatak kapasitesi ve servis doluluğu aynı sayıları aynı kartlarla gösterir.
export function BedKpis({ beds, busy }: { beds: BedCounts; busy?: boolean }) {
  return <div className="kpi-grid" aria-busy={busy}>
    <Kpi label={t('Total Beds')} value={formatNumber(beds.total)} detail={t('In active wards')} icon="bed" />
    {bedStates.map(({ key, label, color }) => <Kpi key={key} label={t(label)} value={formatNumber(beds[key])} status={color} icon={icons[key]}
      detail={beds.total ? t('{0}% of beds', Math.round(100 * beds[key] / beds.total)) : undefined} />)}
    <Kpi label={t('Occupancy Rate')} value={formatRate(beds.occupancyRate)} detail={t('Occupied ÷ total beds')} icon="bedGrid" />
  </div>
}
