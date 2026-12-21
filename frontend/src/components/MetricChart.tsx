import { t } from '../i18n'
import { useId, type CSSProperties } from 'react'

export interface Metric { label: string; value: number }

export function MetricChart({ title, metrics, distribution = false }: {
  title: string; metrics: Metric[]; distribution?: boolean
}) {
  const heading = useId()
  const total = metrics.reduce((sum, item) => sum + item.value, 0)
  const largest = Math.max(1, ...metrics.map(item => item.value))
  const palette = ['var(--accent)', 'var(--success)', 'var(--warning)', 'var(--error)', 'var(--muted)']
  const color = (index: number) => palette[index % palette.length]
  let end = 0
  const segments = total > 0 ? metrics.filter(item => item.value > 0).map(item => {
    const start = end
    end += item.value / total * 100
    return `${color(metrics.indexOf(item))} ${start}% ${end}%`
  }) : []

  return <section className="metric-chart" aria-labelledby={heading}>
    <h3 id={heading}>{t(title)}</h3>
    {distribution && segments.length > 0 && <div className="metric-donut" aria-hidden="true"
      style={{ backgroundImage: `conic-gradient(${segments.join(', ')})` }}><span>{total}</span></div>}
    <ul className="metric-bars">
      {metrics.map(({ label, value }, index) => <li key={label}>
        <div><span>{t(label)}</span><strong>{value}</strong></div>
        <span className="metric-track" aria-hidden="true"><span style={{
          '--metric-size': `${value / largest * 100}%`, '--metric-color': color(index),
        } as CSSProperties} /></span>
      </li>)}
    </ul>
  </section>
}
