import { t } from '../i18n/language'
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
  return <nav className="page-navigation" aria-label={t('Page navigation')}>
    <IconButton icon="back" label={t('Back')} disabled={!canGoBack} onClick={onBack} />
    <IconButton icon="arrow" label={t('Forward')} disabled={!canGoForward} onClick={onForward} />
    <IconButton icon="refresh" label={refreshing ? t('Refreshing…') : t('Refresh')} loading={refreshing}
      disabled={!onRefresh || refreshDisabled || refreshing} onClick={onRefresh} />
  </nav>
}
