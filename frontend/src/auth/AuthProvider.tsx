import { t } from '../i18n/language'
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { refreshPermissions } from './currentSession'
import { hasPermission, type GrantedCodes, type Permission } from './permissions'
import { hasSessionExpired, type AuthSession } from './session'
import { PasswordChangeError, type AuthService, type LoginRequest, type PasswordChange, type Role } from './types'
import { normalizeUsername } from './username'

type AuthContextValue = {
  role: Role | null; sessionMarker: object | null; busy: boolean; notice: string
  username: string | null
  /** Rolün sunucudaki güncel izin kodları; demo girişinde undefined. */
  granted: GrantedCodes
  can(permission: Permission): boolean
  checkPermissions(): Promise<void>
  /** Oturumu ve izinleri sunucudan bir kez okur; demo oturumunda yoktur. */
  recheckAccess?: () => Promise<boolean>
  login(credentials: LoginRequest): Promise<void>
  logout(): Promise<void>
  getAccessToken(): string | null
  isSessionCurrent(): boolean
  renameSignedInUser(previous: string, next: string): void
  /** The password is temporary (#341): only the change screen is shown. */
  passwordChangeRequired: boolean
  /** Own password change (#341); undefined where the sign-in service offers none (demo). */
  changePassword?: (change: PasswordChange) => Promise<void>
}

const AuthContext = createContext<AuthContextValue | null>(null)

// Giriş, çıkış ve korumalı API yanıtları aynı oturum deposunu günceller.
export function AuthProvider({ service, session, children }: {
  service: AuthService; session: AuthSession; children: ReactNode
}) {
  const snapshot = useSyncExternalStore(session.subscribe, session.getSnapshot, session.getSnapshot)
  const { session: active, notice, permissions: granted } = snapshot
  const role = active?.role ?? null
  const can = useCallback((permission: Permission) => hasPermission(role, permission, granted), [role, granted])
  // Geçici ekran verilerini belirteci paylaşmadan belirli bir girişe bağlarız.
  const sessionMarker = useMemo(() => active ? {} : null, [active])
  const isSessionCurrent = useCallback(() => session.getSnapshot().session === active
    && (!active || !hasSessionExpired(active)), [session, active])
  const inFlight = useRef(false)
  const [busy, setBusy] = useState(false)

  // Kullanıcı işlem yapmasa da sunucunun bildirdiği bitiş anında yerel oturum kapatılır.
  useEffect(() => {
    if (!active) return
    const expiresAt = Date.parse(active.expiresAt)
    let timer: ReturnType<typeof setTimeout> | undefined
    function checkExpiry() {
      const remaining = expiresAt - Date.now()
      if (!Number.isFinite(remaining) || remaining <= 0) session.expire(snapshot)
      else timer = setTimeout(checkExpiry, Math.min(remaining, 2_147_483_647))
    }
    checkExpiry()
    return () => clearTimeout(timer)
  }, [active, session, snapshot])

  // Yönetici bir izni verince veya kaldırınca açık oturumun menüsü buna uyar: pencereye dönünce, sunucu bir isteği
  // reddedince ve pencere açıkken en geç bir dakikada bir okunur. Yetkiyi her istekte yine sunucu denetler.
  const permissionCheck = useRef<AbortController | null>(null)
  const checkPermissions = useCallback(async () => {
    permissionCheck.current?.abort()
    const controller = new AbortController()
    permissionCheck.current = controller
    await refreshPermissions(session, undefined, controller.signal)
  }, [session])
  useEffect(() => {
    if (!active || session.synthetic) return
    const check = () => { if (!document.hidden) void checkPermissions() }
    const stopListening = session.onDenied(check)
    window.addEventListener('focus', check)
    document.addEventListener('visibilitychange', check)
    const timer = setInterval(check, 60_000)
    return () => {
      permissionCheck.current?.abort()
      clearInterval(timer)
      stopListening()
      window.removeEventListener('focus', check)
      document.removeEventListener('visibilitychange', check)
    }
  }, [active, session, checkPermissions])

  const changePassword = useMemo(() => {
    const change = service.changePassword
    if (!change) return undefined
    return async (passwords: PasswordChange) => {
      const expected = session.getSnapshot().session
      if (!expected || hasSessionExpired(expected)) throw new PasswordChangeError('session')
      try {
        await change.call(service, expected.accessToken, passwords)
      } catch (error) {
        if (error instanceof PasswordChangeError && error.code === 'session') session.expire(session.getSnapshot())
        throw error
      }
      // This session stays valid; the server ended the account's other sessions.
      session.setPasswordChangeRequired(expected, false)
    }
  }, [service, session])
  const recheckAccess = useMemo(() => session.synthetic ? undefined : () => refreshPermissions(session), [session])

  async function login(credentials: LoginRequest) {
    if (inFlight.current) return
    inFlight.current = true
    setBusy(true)
    session.update(null)
    try {
      const { permissions, ...response } = await service.login(credentials)
      session.update({ ...response, username: normalizeUsername(credentials.username) }, '', permissions)
    } finally { inFlight.current = false; setBusy(false) }
  }

  async function logout() {
    if (inFlight.current) return
    inFlight.current = true
    setBusy(true)
    const accessToken = session.getAccessToken()
    // Sunucudan yanıt gelmeden yerel yetki kaldırılır. Hata oluşursa oturum geri açılmaz.
    session.update(null, t('Signing out…'))
    try {
      if (accessToken) await service.logout(accessToken)
      session.update(null, t('You have signed out.'))
    } catch {
      session.update(null, t('You are signed out on this browser, but server sign-out could not be confirmed. Your server session may remain active until it expires.'))
    } finally { inFlight.current = false; setBusy(false) }
  }

  return <AuthContext.Provider value={{
    role, granted, can, checkPermissions, recheckAccess, username: active?.username ?? null,
    sessionMarker, busy, notice, login, logout, getAccessToken: session.getAccessToken, isSessionCurrent,
    renameSignedInUser: (previous, next) => { session.renameUsername(active, previous, next) },
    passwordChangeRequired: active?.passwordChangeRequired === true, changePassword,
  }}>{children}</AuthContext.Provider>
}

export function useAuth() {
  const value = useContext(AuthContext)
  if (!value) throw new Error('AuthProvider is required')
  return value
}
