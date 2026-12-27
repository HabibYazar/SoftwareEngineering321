import { t } from '../i18n/language'
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import type { GrantedCodes } from '../auth/permissions'
import { categoryOfPath, homePath, listPrimaryRoutes, listWorkflowGroups, patientSearchPath, readPatientProfilePath,
  roleLabels } from '../auth/routing'
import type { Role } from '../auth/types'
import { Button, Icon } from './ui'

interface SidebarProps {
  role: Role | null
  granted?: GrantedCodes
  route: string
  busy: boolean
  onSignOut: () => void
  /** US-01 (#341): opens the own password change screen. */
  onChangePassword?: () => void
}

export function Sidebar({ role, granted, route, busy, onSignOut, onChangePassword }: SidebarProps) {
  const [expanded, setExpanded] = useState(false)
  const activeCategory = categoryOfPath(route)?.id
  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set(activeCategory ? [activeCategory] : []))
  const menuButton = useRef<HTMLButtonElement>(null)
  const groupId = useId()
  const workspace = role ? homePath(role) : '/login'

  // Etkin sayfanın kategorisi her gezinmede açılır; kullanıcının açtığı diğer kategoriler korunur.
  useEffect(() => {
    if (activeCategory) setOpen(previous => previous.has(activeCategory) ? previous : new Set([...previous, activeCategory]))
  }, [activeCategory, route])

  function toggle(category: string) {
    setOpen(previous => {
      const next = new Set(previous)
      if (!next.delete(category)) next.add(category)
      return next
    })
  }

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

  function current(path: string) {
    return route === path ? 'page' : path === patientSearchPath && readPatientProfilePath(route) ? 'location' : undefined
  }

  return <aside className="sidebar" onKeyDown={handleMenuKeys}>
    <div className="sidebar-heading">
      <a className="brand" href={'#' + workspace} onClick={closeMenu}>
        <span className="mark"><Icon name="medical" /></span>
        <span className="brand-name">{t('HMS Community')}<strong>{t('Hospital Management')}</strong></span>
      </a>
      <button ref={menuButton} type="button" className="menu-toggle button button--secondary" aria-expanded={expanded}
        aria-controls="sidebar-menu" onClick={() => setExpanded(previous => !previous)}>
        <Icon name={expanded ? 'close' : 'menu'} /> {t('Menu')}
      </button>
    </div>
    <div id="sidebar-menu" className="sidebar-menu" data-expanded={expanded}>
      <nav className="sidebar-nav" aria-label={t('Main navigation')}>
        <a href={'#' + workspace} aria-current={route === workspace ? 'page' : undefined} onClick={closeMenu}>
          <Icon name={role ? 'home' : 'signIn'} />{role ? ' ' + t('Home') : ' ' + t('Sign in')}</a>
        {listPrimaryRoutes(role, granted).map(({ path, label, icon }) =>
          <a key={path} href={'#' + path} aria-current={current(path)} onClick={closeMenu}><Icon name={icon} /> {t(label)}</a>)}
        {listWorkflowGroups(role, granted).map(({ id, label, icon, routes }) => {
          const isOpen = open.has(id)
          return <div key={id} className="sidebar-nav-group" data-open={isOpen}>
            <button type="button" className="sidebar-category" aria-expanded={isOpen} aria-controls={groupId + id}
              data-active={activeCategory === id || undefined} onClick={() => toggle(id)}>
              <Icon name={icon} /> <span>{t(label)}</span> <span className="sidebar-chevron"><Icon name="chevronDown" /></span>
            </button>
            <div id={groupId + id} className="sidebar-subpages" role="group" aria-label={t(label)} inert={!isOpen}>
              <div>
                {routes.map(({ path, label: page, icon: pageIcon }) =>
                  <a key={path} href={'#' + path} aria-current={current(path)} onClick={closeMenu}><Icon name={pageIcon} /> {t(page)}</a>)}
              </div>
            </div>
          </div>
        })}
      </nav>
      {role && <div className="sidebar-session">
        <div className="sidebar-role">
          <span className="role-mark"><Icon name="staff" /></span>
          <div><span>{t('Signed in as')}</span><strong>{t(roleLabels[role])}</strong></div>
        </div>
        {onChangePassword && <Button variant="tertiary" disabled={busy} onClick={() => {
          closeMenu()
          onChangePassword()
        }}>
          <Icon name="staff" /> {t('Change password')}
        </Button>}
        <Button variant="tertiary" disabled={busy} onClick={() => {
          closeMenu()
          onSignOut()
        }}>
          <Icon name="signOut" /> {t('Sign out')}
        </Button>
      </div>}
    </div>
  </aside>
}
