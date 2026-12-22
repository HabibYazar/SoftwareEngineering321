import { useLayoutEffect, useRef, useState } from 'react'
import type { GrantedCodes } from '../auth/permissions'
import { resolvePath } from '../auth/routing'
import type { Role } from '../auth/types'
import { createAppHistory, type NavigationSnapshot } from './history'

// Hash adresleri korunur. History API'ye yalnızca dahili rota ve konum işareti yazılır.
export function useAppNavigation(role: Role | null, confirmBrowserLeave: () => boolean,
  requestLeave: (continueNavigation: () => void) => void, cancelConfirmation?: () => void, granted?: GrantedCodes) {
  const browserGuard = useRef(confirmBrowserLeave)
  useLayoutEffect(() => { browserGuard.current = confirmBrowserLeave }, [confirmBrowserLeave])
  const [history] = useState(() => createAppHistory({
    read: () => ({ path: window.location.hash.slice(1), state: window.history.state }),
    replace: (path, marker) => window.history.replaceState(marker, '', '#' + path),
    push: (path, marker) => window.history.pushState(marker, '', '#' + path),
    go: delta => window.history.go(delta),
  }, () => browserGuard.current()))
  const [position, setPosition] = useState<NavigationSnapshot>(() => ({
    path: resolvePath(window.location.hash.slice(1), role, granted),
    canGoBack: false,
    canGoForward: false,
  }))

  useLayoutEffect(() => {
    // Yetki değişimi ve geçmiş dönüşü, sayfa çizilmeden önce rotayı tekrar doğrular.
    const sync = () => setPosition(history.sync(role, granted))
    sync()
    const events = ['popstate', 'hashchange', 'pageshow'] as const
    const syncBrowser = () => { cancelConfirmation?.(); sync() }
    events.forEach(event => window.addEventListener(event, syncBrowser))
    return () => events.forEach(event => window.removeEventListener(event, syncBrowser))
  }, [history, role, cancelConfirmation, granted])

  return {
    ...position,
    path: resolvePath(position.path, role, granted),
    navigate: (path: string) => {
      if (path !== position.path && resolvePath(path, role, granted) === path) {
        requestLeave(() => setPosition(history.navigate(path, true)))
      }
    },
    back: () => requestLeave(() => setPosition(history.move(-1, true))),
    forward: () => requestLeave(() => setPosition(history.move(1, true))),
  }
}
