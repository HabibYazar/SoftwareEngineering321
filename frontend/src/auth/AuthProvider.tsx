import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { hasSessionExpired, type AuthSession } from './session'
import type { AuthService, LoginRequest, Role } from './types'
import { normalizeUsername } from './username'

type AuthContextValue = {
  role: Role | null; sessionMarker: object | null; busy: boolean; notice: string
  directoryAccess?: boolean
  checkDirectory?: () => Promise<boolean>
  username: string | null
  login(credentials: LoginRequest): Promise<void>
  logout(): Promise<void>
  getAccessToken(): string | null
  isSessionCurrent(): boolean
  renameSignedInUser(previous: string, next: string): void
}

const AuthContext = createContext<AuthContextValue | null>(null)

// Giriş, çıkış ve korumalı API yanıtları aynı oturum deposunu günceller.
export function AuthProvider({ service, session, children }: {
  service: AuthService; session: AuthSession; children: ReactNode
}) {
  const snapshot = useSyncExternalStore(session.subscribe, session.getSnapshot)
  const { session: active, notice } = snapshot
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

  // Only this read-only grant can be verified without a privileged matrix or patient data.
  // Ignore stale probes, including those that finish after a different account signs in.
  const probe = useRef<AbortController | null>(null)
  const checkDirectory=useCallback(async()=>{
    if(!active || session.synthetic) return false
    const current=session.getSnapshot()
    if(current.session!==active)return false
    if(hasSessionExpired(active)){session.expire(current);return false}
    probe.current?.abort()
    const controller=new AbortController()
    probe.current=controller
    const response=await fetch('/api/v1/departments',{
      headers:{Authorization:'Bearer '+active.accessToken},cache:'no-store',redirect:'error',
      credentials:'omit',signal:AbortSignal.any([controller.signal,AbortSignal.timeout(15000)]),
    })
    if(response.status===401){session.expire(current);return false}
    if(response.status!==403&&!response.ok)throw Error('Directory unavailable')
    const allowed=response.ok&&Array.isArray(await response.json())
    if(!controller.signal.aborted)session.setDirectoryAccess(active,allowed)
    return allowed
  },[active,session])
  useEffect(()=>{
    if(!active || session.synthetic || active.role==='Administrator')return
    const refresh=()=>{if(!document.hidden)void checkDirectory().catch(()=>{})}
    if(session.getSnapshot().directoryAccess===undefined)refresh()
    window.addEventListener('focus',refresh)
    document.addEventListener('visibilitychange',refresh)
    const timer=setInterval(refresh,60000)
    return ()=>{
      probe.current?.abort()
      clearInterval(timer)
      window.removeEventListener('focus',refresh)
      document.removeEventListener('visibilitychange',refresh)
    }
  },[active,session,checkDirectory])

  async function login(credentials: LoginRequest) {
    if (inFlight.current) return
    inFlight.current = true
    setBusy(true)
    session.update(null)
    try {
      const response = await service.login(credentials)
      session.update({ ...response, username: normalizeUsername(credentials.username) })
    } finally { inFlight.current = false; setBusy(false) }
  }

  async function logout() {
    if (inFlight.current) return
    inFlight.current = true
    setBusy(true)
    const accessToken = session.getAccessToken()
    // Sunucudan yanıt gelmeden yerel yetki kaldırılır. Hata oluşursa oturum geri açılmaz.
    session.update(null, 'Signing out…')
    try {
      if (accessToken) await service.logout(accessToken)
      session.update(null, 'You have signed out.')
    } catch {
      session.update(null, 'You are signed out on this browser, but server sign-out could not be confirmed. Your server session may remain active until it expires.')
    } finally { inFlight.current = false; setBusy(false) }
  }

  return <AuthContext.Provider value={{
    role: active?.role ?? null, username: active?.username ?? null,
    directoryAccess: snapshot.directoryAccess,
    checkDirectory: session.synthetic || !active ? undefined : checkDirectory,
    sessionMarker, busy, notice, login, logout, getAccessToken: session.getAccessToken, isSessionCurrent,
    renameSignedInUser: (previous, next) => { session.renameUsername(active, previous, next) },
  }}>{children}</AuthContext.Provider>
}

export function useAuth() {
  const value = useContext(AuthContext)
  if (!value) throw new Error('AuthProvider is required')
  return value
}
