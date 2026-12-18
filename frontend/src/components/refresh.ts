export type RefreshRequest<T> = { load: T; revision: number; attempt: number }

export type RefreshControlState = { onRefresh: () => void; disabled: boolean; refreshing: boolean }
export type RegisterHeaderRefresh = (controls: RefreshControlState | null) => void

export function headerRefreshForScope(scope: object,
  page: { scope: object; controls: RefreshControlState } | null,
  fallback?: RefreshControlState,
) {
  return page?.scope === scope ? page.controls : fallback
}

export function refreshOutcome<T>(
  requested: RefreshRequest<T>, active: RefreshRequest<T>,
  status: 'loading' | 'unavailable' | 'success' | 'error',
) {
  if (requested.load !== active.load || requested.revision !== active.revision || requested.attempt !== active.attempt) return 'cancelled'
  return status === 'loading' ? 'pending' : status === 'unavailable' ? 'cancelled' : status
}
