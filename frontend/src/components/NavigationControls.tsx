import { t } from '../i18n'
import { Button, Icon } from './ui'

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
  return <nav className="page-navigation" aria-label={t("Page navigation")}>
    <Button variant="tertiary" disabled={!canGoBack} onClick={onBack}><Icon name="back" /> {t("Back")}</Button>
    <Button variant="tertiary" disabled={!canGoForward} onClick={onForward}><Icon name="arrow" /> {t("Forward")}</Button>
    <Button variant="tertiary" disabled={!onRefresh || refreshDisabled || refreshing} loading={refreshing} onClick={onRefresh}>
      {!refreshing && <Icon name="refresh" />}{t(refreshing ? 'Refreshing…' : 'Refresh')}
    </Button>
  </nav>
}
