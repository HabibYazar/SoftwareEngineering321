import { t } from '../../i18n/language'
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
  const count = data?.events.reduce((sum, event) => sum + ('count' in event ? event.count : 1), 0) ?? 0
  const period = data ? formatDateTime(data.now - 86_400_000) + ' – ' + formatDateTime(data.now) : ''
  return <section className="audit-activity" aria-label={t('Activity of the last 24 hours')} aria-busy={state.status === 'loading'}>
    {state.status === 'error' && <div className="audit-activity-notice"><Alert tone="error">{t('The activity of the last 24 hours could not be loaded. {0}', workflowMessage(state.error))}</Alert>
      <Button variant="secondary" onClick={retry}>{t('Try again')}</Button></div>}
    {!data && state.status === 'loading' && <p className="resource-loading" role="status">{t('Loading the activity of the last 24 hours…')}</p>}
    {data && <>
      {data.since !== null && <div className="audit-activity-notice"><Alert tone="warning">{t('There are too many events to read them all. The figures cover {0} to {1} only; earlier hours are left out.', formatDateTime(data.since), formatDateTime(data.now))}</Alert></div>}
      <ChartCard title={t('Activity in the Last 24 Hours')} description={(count === 1 ? t('{0} event · {1}', formatNumber(count), period) : t('{0} events · {1}', formatNumber(count), period))} legend={totals.map(({ key, label, color }) => ({ key, label, color }))}
        table={{ head: [t('Hour'), ...totals.map(item => item.label), t('Total')], rows: hours.map(hour => [hour.title, ...totals.map(({ key }) => hour.complete ? hour.counts[key] : t('Not complete')),
          hour.complete ? resultKeys.reduce((sum, key) => sum + hour.counts[key], 0) : t('Not complete')]) }}>
        {({ hidden }) => count ? <ColumnChart label={t('Audit events by hour and result')} categories={hours.map(hour => hour.label)}
          titles={hours.map(hour => (hour.complete ? hour.title : t('{0} (not complete)', hour.title)))} series={series.filter(item => !hidden.has(item.key))} /> : <ChartEmpty>{t('No audit events in the last 24 hours.')}</ChartEmpty>}
      </ChartCard>
      <ChartCard title={t('Events by Result')} description={t('Last 24 hours')} table={{ head: [t('Result'), t('Events')], rows: totals.map(item => [t(item.label), item.value]) }}>
        {({ hidden, toggle }) => count ? <DonutChart label={t('Audit events by result')} unit={t('Events')} slices={totals} hidden={hidden} onToggle={toggle} /> : <ChartEmpty>{t('No audit events in the last 24 hours.')}</ChartEmpty>}
      </ChartCard>
    </>}
  </section>
}
