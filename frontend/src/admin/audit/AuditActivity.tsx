import { useMemo } from 'react'
import { ChartCard } from '../../components/charts/ChartCard'
import { ChartEmpty, ColumnChart, DonutChart, formatNumber, type Series } from '../../components/charts/Charts'
import { formatDateTime } from '../../components/time'
import { Alert, Button } from '../../components/ui'
import type { useResource } from '../../components/useResource'
import { workflowMessage } from '../../sprintWorkflows/http'
import type { Activity } from './activityReader'
import { auditHours, resultKeys } from './auditBuckets'
import { auditResults } from './auditModel'
import './activity.css'

export type ActivitySnapshot = Activity & { now: number }
const look = { ...auditResults, OTHER: { label: 'Other', color: 'var(--status-cancelled)' } }

// Yalnızca zaman ve sonuç sayıları; kullanıcı adı, kayıt kimliği veya ayrıntı içermez.
export function AuditActivity({ resource }: { resource: ReturnType<typeof useResource<ActivitySnapshot>> }) {
  const { state, lastSuccess, retry } = resource
  const data = state.status === 'success' ? state.data : lastSuccess?.data
  const hours = useMemo(() => data ? auditHours(data.events, data.now, data.since) : [], [data])
  const totals = resultKeys.map(key => ({ key, ...look[key], value: hours.reduce((sum, hour) => sum + hour.counts[key], 0) }))
    .filter(item => item.key !== 'OTHER' || item.value > 0)
  const series: Series[] = totals.map(({ key, label, color }) => ({ key, label, color, values: hours.map(hour => hour.complete ? hour.counts[key] : null) }))
  const count = data?.events.length ?? 0
  const period = data ? formatDateTime(data.now - 86_400_000) + ' – ' + formatDateTime(data.now) : ''
  return <section className="audit-activity" aria-label="Activity of the last 24 hours" aria-busy={state.status === 'loading'}>
    {state.status === 'error' && <div className="audit-activity-notice"><Alert tone="error">The activity of the last 24 hours could not be loaded. {workflowMessage(state.error)}</Alert>
      <Button variant="secondary" onClick={retry}>Try again</Button></div>}
    {!data && state.status === 'loading' && <p className="resource-loading" role="status">Loading the activity of the last 24 hours…</p>}
    {data && <>
      {data.since !== null && <div className="audit-activity-notice"><Alert tone="warning">There are too many events to read them all. The figures cover {formatDateTime(data.since)} to {formatDateTime(data.now)} only; earlier hours are left out.</Alert></div>}
      <ChartCard title="Activity in the Last 24 Hours" description={formatNumber(count) + (count === 1 ? ' event · ' : ' events · ') + period} legend={totals.map(({ key, label, color }) => ({ key, label, color }))}
        table={{ head: ['Hour', ...totals.map(item => item.label), 'Total'], rows: hours.map(hour => [hour.title, ...totals.map(({ key }) => hour.complete ? hour.counts[key] : 'Not complete'),
          hour.complete ? resultKeys.reduce((sum, key) => sum + hour.counts[key], 0) : 'Not complete']) }}>
        {({ hidden }) => count ? <ColumnChart label="Audit events by hour and result" categories={hours.map(hour => hour.label)}
          titles={hours.map(hour => hour.title + (hour.complete ? '' : ' (not complete)'))} series={series.filter(item => !hidden.has(item.key))} /> : <ChartEmpty>No audit events in the last 24 hours.</ChartEmpty>}
      </ChartCard>
      <ChartCard title="Events by Result" description="Last 24 hours" table={{ head: ['Result', 'Events'], rows: totals.map(item => [item.label, item.value]) }}>
        {({ hidden, toggle }) => count ? <DonutChart label="Audit events by result" unit="Events" slices={totals} hidden={hidden} onToggle={toggle} /> : <ChartEmpty>No audit events in the last 24 hours.</ChartEmpty>}
      </ChartCard>
    </>}
  </section>
}
