import { t } from '../i18n'
import { useId, type CSSProperties } from 'react'
import { wardStatusCounts, type Ward } from '../sprintWorkflows/model'
import { bedStatusLabels, type BedStatus } from '../wards/inventory'
import './wardAnalytics.css'

const statuses = ['OCCUPIED', 'AVAILABLE', 'CLEANING', 'OUT_OF_SERVICE'] as const satisfies readonly BedStatus[]
const colors: Record<BedStatus, string> = {
  OCCUPIED: 'var(--ward-occupied)',
  AVAILABLE: 'var(--ward-available)',
  CLEANING: 'var(--ward-cleaning)',
  OUT_OF_SERVICE: 'var(--ward-out-of-service)',
}
const countFormat = new Intl.NumberFormat('en')
const rateFormat = new Intl.NumberFormat('en', { style: 'percent', maximumFractionDigits: 1 })

export function WardAnalytics({ wards }: { wards: Ward[] }) {
  const heading = useId()
  const rows = wards.map(ward => {
    const counts = wardStatusCounts(ward)
    return { id: ward.id, name: ward.name, counts, total: statuses.reduce((sum, status) => sum + counts[status], 0) }
  })
  const total = rows.reduce((sum, ward) => sum + ward.total, 0)

  if (!total) return <p className="ward-analytics-empty" role="status">
    {t(wards.length ? 'No beds are recorded in active wards.' : 'No active wards are available.')}
  </p>

  const count = (status: BedStatus) => rows.reduce((sum, ward) => sum + ward.counts[status], 0)
  const largestWard = Math.max(...rows.map(ward => ward.total))
  let start = 0
  const segments = statuses.flatMap(status => {
    const amount = count(status)
    if (!amount) return []
    const end = start + 100 * amount / total
    const segment = colors[status] + ' ' + start + '% ' + end + '%'
    start = end
    return [segment]
  })

  return <div className="ward-analytics">
    <dl className="ward-statistics" aria-label={t("Bed capacity summary")}>
      <div><dt>{t("Total beds")}</dt><dd>{countFormat.format(total)}</dd></div>
      {statuses.map(status => <div key={status} data-bed-state={status}>
        <dt>{t(bedStatusLabels[status])} {t("beds")}</dt><dd>{countFormat.format(count(status))}</dd>
      </div>)}
      <div><dt>{t("Occupancy rate")}</dt><dd>{rateFormat.format(count('OCCUPIED') / total)}</dd>
        <dd className="ward-rate-detail">{t("Occupied beds ÷ total beds")}</dd>
      </div>
    </dl>
    <div className="ward-charts">
      <section className="ward-chart" aria-labelledby={heading + '-wards'}>
        <h3 id={heading + '-wards'}>{t("Bed capacity by ward")}</h3>
        <p className="muted">{t("Bar length shows each ward’s capacity relative to the largest ward.")}</p>
        <ul className="ward-chart-list">
          {rows.map(ward => <li key={ward.id}>
            <div className="ward-chart-row"><h4>{ward.name}</h4><span>{countFormat.format(ward.total)} {t("beds")}</span></div>
            {ward.total > 0 && <div className="ward-bar-track" aria-hidden="true">
              {statuses.filter(status => ward.counts[status] > 0).map(status => <span key={status} data-bed-state={status}
                style={{ inlineSize: 100 * ward.counts[status] / largestWard + '%' }} />)}
            </div>}
            <ul className="ward-chart-legend" aria-label={t('Bed statuses for ' + ward.name)}>
              {statuses.map(status => <li key={status} data-bed-state={status}>
                <span>{t(bedStatusLabels[status])}</span><strong>{countFormat.format(ward.counts[status])}</strong>
              </li>)}
            </ul>
          </li>)}
        </ul>
      </section>
      <section className="ward-chart" aria-labelledby={heading + '-distribution'}>
        <h3 id={heading + '-distribution'}>{t("Hospital-wide bed status")}</h3>
        <p className="muted">{t("Beds in active wards.")}</p>
        <div className="ward-donut" aria-hidden="true"
          style={{ '--ward-donut-fill': 'conic-gradient(' + segments.join(', ') + ')' } as CSSProperties}>
          <div><strong>{countFormat.format(total)}</strong><span>{t("Total beds")}</span></div>
        </div>
        <ul className="ward-chart-legend ward-distribution" aria-label={t("Hospital-wide bed status counts and percentages")}>
          {statuses.map(status => <li key={status} data-bed-state={status}>
            <span>{t(bedStatusLabels[status])}</span><strong>{countFormat.format(count(status))}</strong>
            <span className="muted">{rateFormat.format(count(status) / total)}</span>
          </li>)}
        </ul>
      </section>
    </div>
  </div>
}
