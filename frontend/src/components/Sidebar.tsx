import { t } from '../i18n'
import { useRef, useState, type KeyboardEvent } from 'react'
import { homePath, listWorkflowGroups, patientSearchPath, readPatientProfilePath, roleLabels } from '../auth/routing'
import type { Role } from '../auth/types'
import { Button, Icon } from './ui'

interface SidebarProps {
  directoryAccess?: boolean
  role: Role | null
  route: string
  busy: boolean
  onSignOut: () => void
}

export function Sidebar({ directoryAccess, role, route, busy, onSignOut }: SidebarProps) {
  const [expanded, setExpanded] = useState(false)
  const menuButton = useRef<HTMLButtonElement>(null)
  const workspace = role ? homePath(role) : '/login'
  const groups = listWorkflowGroups(role, directoryAccess)

  function closeMenu() {
    setExpanded(false)
    if (expanded && menuButton.current?.getClientRects().length) menuButton.current.focus()
  }

  function handleMenuKeys(event: KeyboardEvent) {
    if (event.key === 'Escape' && expanded && menuButton.current?.getClientRects().length) {
      event.preventDefault()
      closeMenu()
    }
  }

  return <aside className="sidebar" onKeyDown={handleMenuKeys}>
    <div className="sidebar-heading">
      <a className="brand" href={'#' + workspace} onClick={closeMenu}>
        <span className="mark"><Icon name="medical" /></span>
        <span className="brand-name">{t("HMS Community")}<strong>{t("Hospital management")}</strong></span>
      </a>
      <button ref={menuButton} type="button" className="menu-toggle button button--secondary" aria-expanded={expanded}
        aria-controls="sidebar-menu" onClick={() => setExpanded(previous => !previous)}>
        <Icon name={expanded ? 'close' : 'menu'} /> {t("Menu")}
      </button>
    </div>
    <div id="sidebar-menu" className="sidebar-menu" data-expanded={expanded}>
      <nav className="sidebar-nav" aria-label={t("Main navigation")}>
        <a href={'#' + workspace} aria-current={route === workspace ? 'page' : undefined} onClick={closeMenu}>
          <Icon name={role ? 'home' : 'signIn'} /> {t(role ? 'Home' : 'Sign in')}
        </a>
        {groups.map(group => <div key={group.label} className="sidebar-nav-group" role="group" aria-label={t(group.label)}>
          <span className="menu-caption" aria-hidden="true">{t(group.label)}</span>
          {group.routes.map(({ path, label, icon }) =>
          <a key={path} href={'#' + path} aria-current={route === path ? 'page'
            : path === patientSearchPath && readPatientProfilePath(route) ? 'location' : undefined} onClick={closeMenu}>
            <Icon name={icon} /> {t(label)}
          </a>)}
        </div>)}
      </nav>
      {role && <div className="sidebar-session">
        <div className="sidebar-role">
          <span className="role-mark"><Icon name="staff" /></span>
          <div><span>{t("Signed in as")}</span><strong>{t(roleLabels[role])}</strong></div>
        </div>
        <Button variant="tertiary" disabled={busy} onClick={() => {
          closeMenu()
          onSignOut()
        }}>
          <Icon name="signOut" /> {t("Sign out")}
        </Button>
      </div>}
    </div>
  </aside>
}
