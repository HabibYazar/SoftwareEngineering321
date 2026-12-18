import { isLoginResponse, type LoginResponse } from './types.ts'

// Tarih, sunucunun verdiği mutlak bitiş anıdır. Sunucu yetki denetimi ayrıca yürür.
export function hasSessionExpired(session: LoginResponse, now = Date.now()): boolean {
  const expiresAt = Date.parse(session.expiresAt)
  return !Number.isFinite(expiresAt) || expiresAt <= now
}

type SignedInSession = LoginResponse & { username?: string }

interface SessionSnapshot {
  session: SignedInSession | null
  notice: string
}

// Sekme saklaması yalnızca kimlik doğrulama alanlarını içerir; parola veya ekran verisi yazılmaz.
export type SessionStorageAccess = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

function sessionFields(session: SignedInSession): SignedInSession {
  const { accessToken, tokenType, role, expiresAt, username } = session
  const response = { accessToken, tokenType, role, expiresAt }
  return typeof username === 'string' && /^[a-z0-9._-]{3,50}$/.test(username) ? { ...response, username } : response
}

// İstek katmanı ile React aynı bellek içi oturumu okur; opsiyonel sekme saklaması F5 sonrası geri yükler.
export function createAuthSession(storage: SessionStorageAccess | null = null, synthetic = false,
  isDemoSession?: (session: SignedInSession) => boolean) {
  const storedSessionKey = synthetic ? 'hms.community.demo-session.v1' : 'hms.community.session.v1'

  function canPersist(session: SignedInSession) {
    return !hasSessionExpired(session)
      && (synthetic ? isDemoSession?.(session) === true : !session.accessToken.startsWith('demo-'))
  }

  function clearStoredSession() {
    if (!storage) return
    try { storage.removeItem(storedSessionKey) } catch {
      try { storage.setItem(storedSessionKey, '') } catch { /* Storage unavailable. */ }
    }
  }

  function restoreSession(): SignedInSession | null {
    if (!storage) return null
    try {
      const raw = storage.getItem(storedSessionKey)
      if (!raw) return null
      const value: unknown = JSON.parse(raw)
      if (isLoginResponse(value) && canPersist(value)) return sessionFields(value)
    } catch { /* Storage unavailable or invalid JSON. */ }
    clearStoredSession()
    return null
  }

  let snapshot: SessionSnapshot = { session: restoreSession(), notice: '' }
  const listeners = new Set<() => void>()

  function update(session: SignedInSession | null, notice = '') {
    snapshot = { session, notice }
    if (storage && session && canPersist(session)) {
      try { storage.setItem(storedSessionKey, JSON.stringify(sessionFields(session))) } catch { clearStoredSession() }
    } else clearStoredSession()
    listeners.forEach(listener => listener())
  }

  return {
    synthetic,
    getSnapshot: () => snapshot,
    getAccessToken: () => snapshot.session?.accessToken ?? null,
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    update,
    // Önceki oturumdan geç dönen 401, yeni girişin belirtecini silemez.
    expire(requestSnapshot: SessionSnapshot) {
      if (snapshot === requestSnapshot && snapshot.session) {
        update(null, 'Your session has expired. Sign in again.')
      }
    },
  }
}

export type AuthSession = ReturnType<typeof createAuthSession>
