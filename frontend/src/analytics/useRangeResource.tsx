import { lower, t } from '../i18n/language'
import { useCallback, useState } from 'react'
import type { RegisterHeaderRefresh } from '../components/refresh'
import { useHeaderRefresh, useRefreshableResource, type CompanionResource } from '../components/refreshFeedback'
import { DateRangeControl } from '../components/DateRangeControl'
import { lastDays, type DateRange } from '../components/dateRange'
import { formatDay, hospitalToday } from '../components/time'
import { Alert, Button } from '../components/ui'
import { workflowMessage } from '../sprintWorkflows/http'
import './analytics.css'

// Sayfadaki bütün grafiklerin tek veri kaynağı: bir tarih aralığı, bir istek, bir sonuç.
// Aralık değişirken önceki sonuç ekranda kalır; böylece açık olan büyütülmüş grafik kapanmaz.
export function useRangeResource<T extends DateRange>(
  request: ((range: DateRange, signal: AbortSignal) => Promise<T>) | undefined, label: string,
  registerHeader: RegisterHeaderRefresh | undefined, days = 14, companions: CompanionResource[] = [],
) {
  const today = hospitalToday()
  const [range, setRange] = useState(() => lastDays(today, days))
  const load = useCallback((signal: AbortSignal) => request!(range, signal), [request, range])
  const resource = useRefreshableResource(request ? load : null, label, false, 0, companions)
  const { state, refresh, refreshing } = resource
  const loading = state.status === 'loading'
  useHeaderRefresh(registerHeader, refresh, !request || resource.loading, refreshing)
  const [kept, setKept] = useState<{ request: typeof request; data: T; revision: number }>()
  if (state.status === 'success' && kept?.data !== state.data) setKept({ request, data: state.data, revision: (kept?.revision ?? 0) + 1 })
  const data = state.status === 'success' ? state.data : kept?.request === request ? kept?.data : undefined

  const changeRange = useCallback((next: DateRange) => setRange(previous =>
    previous.from === next.from && previous.to === next.to ? previous : next), [])
  return {
    today, range, data, loading, refresh, resource, revision: kept?.revision ?? 0,
    control: <DateRangeControl value={range} today={today} onChange={changeRange} />,
    notice: !request ? <Alert>{t('Live analytics need the HMS server and are not available in demo mode.')}</Alert>
      : state.status === 'error' ? <div className="analytics-error">
        <Alert tone="error">{workflowMessage(state.error)}{data && ' ' + t('Showing {0} – {1}.', formatDay(data.from), formatDay(data.to))}</Alert>
        <Button variant="secondary" onClick={() => refresh()}>{t('Try again')}</Button>
      </div> : !data ? <p className="resource-loading" role="status">{t('Loading {0}…', lower(label))}</p> : null,
  }
}
