import { t } from '../i18n'
import { useLayoutEffect, useRef } from 'react'
import { workflowMessage } from '../sprintWorkflows/http'
import { useFeedback, type Announce } from './FeedbackProvider'
import { refreshOutcome, type RefreshRequest, type RegisterHeaderRefresh } from './refresh'
import { Button } from './ui'
import { useResource } from './useResource'

const hospitalTime = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Istanbul', hour: '2-digit', minute: '2-digit', second: '2-digit',
})

export type RefreshReport = (version: number, outcome: 'loading' | 'success' | 'error' | 'cancelled', demo?: boolean) => void

export function useReportRefresh(report: RefreshReport | undefined, version: number,
  status: 'loading' | 'unavailable' | 'success' | 'error', demo = false,
) {
  useLayoutEffect(() => {
    report?.(version, status === 'unavailable' ? 'cancelled' : status, demo)
  }, [demo, report, status, version])
}

export function useRefreshableResource<T>(load: ((signal: AbortSignal) => Promise<T>) | null,
  label: string, demo: boolean, revision = 0,
) {
  const resource = useResource(load, revision)
  const { state, attempt, lastSuccess, retry } = resource
  const feedback = useFeedback()
  const manual = useRef<(RefreshRequest<typeof load> & { announce: Announce }) | null>(null)
  const active = { load, revision, attempt }
  const outcome = manual.current ? refreshOutcome(manual.current, active, state.status) : null
  const prefix = demo ? 'Demo: ' : ''

  useLayoutEffect(() => {
    if (outcome === null || outcome === 'pending') return
    const announce = manual.current?.announce
    manual.current = null
    if (outcome === 'success') announce?.('success', prefix + t(label) + ' · ' + t('Page data refreshed.'))
    if (outcome === 'error' && state.status === 'error') {
      announce?.('error', prefix + t('Could not refresh') + ' · ' + t(label) + '. ' + t(workflowMessage(state.error)))
    }
  }, [label, outcome, prefix, state])

  function refresh() {
    if (manual.current || !load || state.status === 'loading' || !feedback.isCurrent()) return false
    manual.current = { ...active, attempt: attempt + 1, announce: feedback.begin() }
    retry()
    return true
  }
  return { ...resource, display: { ...resource, state: lastSuccess ?? state, retry: refresh },
    refreshing: outcome === 'pending', refresh }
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
    {/* The page header already has a Refresh button on routed pages. */}
    {!registerHeader && <Button variant="secondary" disabled={blocked} loading={refreshing}
      onClick={onRefresh}>{t(refreshing ? 'Refreshing…' : label)}</Button>}
    {lastSuccess && <small className="muted">{t("Last updated")} <time dateTime={new Date(lastSuccess.timestamp).toISOString()}>
      {hospitalTime.format(lastSuccess.timestamp)}</time> {t("· Türkiye Time (UTC+03:00)")}</small>}
  </div>
}
