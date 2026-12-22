import { IconButton } from './ui'

interface NavigationControlsProps {
  canGoBack: boolean
  canGoForward: boolean
  onBack: () => void
  onForward: () => void
  onRefresh?: () => void
  refreshDisabled?: boolean
  refreshing?: boolean
}

// Sayfa eylemleri doğal düğme kullanır. Devre dışı eylemler tıklama veya klavyeyle çalışmaz.
export function NavigationControls({ canGoBack, canGoForward, onBack, onForward, onRefresh, refreshDisabled, refreshing }: NavigationControlsProps) {
  return <nav className="page-navigation" aria-label="Page navigation">
    <IconButton icon="back" label="Back" disabled={!canGoBack} onClick={onBack} />
    <IconButton icon="arrow" label="Forward" disabled={!canGoForward} onClick={onForward} />
    <IconButton icon="refresh" label={refreshing ? 'Refreshing…' : 'Refresh'} loading={refreshing}
      disabled={!onRefresh || refreshDisabled || refreshing} onClick={onRefresh} />
  </nav>
}
