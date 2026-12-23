import { lower, t } from '../i18n/language'
import { useLayoutEffect, useRef } from 'react'
import { workflowMessage } from '../sprintWorkflows/http'
import { useFeedback, type Announce } from './FeedbackProvider'
import { formatTimestamp } from './time'
import { combinedStatus, refreshOutcome, type RefreshRequest, type RegisterHeaderRefresh } from './refresh'
import { Button } from './ui'
import { useResource } from './useResource'

export type RefreshReport = (version: number, outcome: 'loading' | 'success' | 'error' | 'cancelled', demo?: boolean) => void

export function useReportRefresh(report: RefreshReport | undefined, version: number,
  status: 'loading' | 'unavailable' | 'success' | 'error', demo = false,
) {
  useLayoutEffect(() => {
    report?.(version, status === 'unavailable' ? 'cancelled' : status, demo)
  }, [demo, report, status, version])
}

/** Ekranda birlikte görünen başka bir kaynak: elle yenileme onu da yeniden okur ve sonucuna katar. */
export type CompanionResource = Pick<ReturnType<typeof useResource<unknown>>, 'state' | 'retry'>

export function useRefreshableResource<T>(load: ((signal: AbortSignal) => Promise<T>) | null,
  label: string, demo: boolean, revision = 0, companions: CompanionResource[] = [],
) {
  const resource = useResource(load, revision)
  const { state, attempt, lastSuccess, retry } = resource
  const feedback = useFeedback()
  const manual = useRef<(RefreshRequest<typeof load> & { announce: Announce }) | null>(null)
  const active = { load, revision, attempt }
  const states = [state, ...companions.map(item => item.state)]
  const status = combinedStatus(states.map(item => item.status))
  const loading = status === 'loading'
  const failed = states.find(item => item.status === 'error')
  // Bütün kaynaklar bitmeden sonuç bildirilmez; biri okunamazsa yenileme başarılı sayılmaz.
  const outcome = manual.current ? refreshOutcome(manual.current, active, status) : null
  const prefix = demo ? t('Demo:') + ' ' : ''

  useLayoutEffect(() => {
    if (outcome === null || outcome === 'pending') return
    const announce = manual.current?.announce
    manual.current = null
    if (outcome === 'success') announce?.('success', prefix + t('{0} refreshed.', label))
    if (outcome === 'error' && failed?.status === 'error') {
      announce?.('error', t('{0}Could not refresh {1}. {2}', prefix, lower(label), workflowMessage(failed.error)))
    }
  }, [label, outcome, prefix, failed])

  function refresh() {
    if (manual.current || status === 'unavailable' || loading || !feedback.isCurrent()) return false
    manual.current = { ...active, attempt: load ? attempt + 1 : attempt, announce: feedback.begin() }
    if (load) retry()
    for (const item of companions) if (item.state.status !== 'unavailable') item.retry()
    return true
  }
  return { ...resource, display: { ...resource, state: lastSuccess ?? state, retry: refresh },
    loading, refreshing: outcome === 'pending', refresh }
}

export function useHeaderRefresh(registerHeader: RegisterHeaderRefresh | undefined, onRefresh: () => void,
  blocked: boolean, refreshing: boolean,
) {
  const latestRefresh = useRef(onRefresh)
  useLayoutEffect(() => { latestRefresh.current = onRefresh }, [onRefresh])
  useLayoutEffect(() => {
    if (!registerHeader) return
    registerHeader({ onRefresh: () => latestRefresh.current(), disabled: blocked, refreshing })
    return () => registerHeader(null)
  }, [registerHeader, blocked, refreshing])
}

export function RefreshControl({ label, pending, refreshing, lastSuccess, onRefresh, disabled, registerHeader }: {
  label: string; pending: boolean; refreshing: boolean; lastSuccess?: { timestamp: number }
  onRefresh: () => void; disabled?: boolean; registerHeader?: RegisterHeaderRefresh
}) {
  const blocked = pending || refreshing || Boolean(disabled)
  useHeaderRefresh(registerHeader, onRefresh, blocked, refreshing)

  return <div className="refresh-feedback">
    <Button variant="secondary" disabled={blocked} loading={refreshing}
      onClick={onRefresh}>{refreshing ? t('Refreshing…') : label}</Button>
    {lastSuccess && <small className="muted">{t('Last updated')} <time dateTime={new Date(lastSuccess.timestamp).toISOString()}>
      {formatTimestamp(lastSuccess.timestamp)}</time></small>}
  </div>
}
