import { t } from '../i18n/language.ts'
import { isLoginResponse, type LoginResponse } from './types.ts'
import { normalizeUsername, validUsername } from './username.ts'

// Tarih, sunucunun verdiği mutlak bitiş anıdır. Sunucu yetki denetimi ayrıca yürür.
export function hasSessionExpired(session: LoginResponse, now = Date.now()): boolean {
  const expiresAt = Date.parse(session.expiresAt)
  return !Number.isFinite(expiresAt) || expiresAt <= now
}

type SignedInSession = LoginResponse & { username?: string }

interface SessionSnapshot {
  session: SignedInSession | null
  notice: string
  /** Aynı girişin görüntüleri aynı numarayı taşır; izin listesi değişince numara değişmez. */
  signIn: number
  /** Rolün sunucudan okunan izin kodları. Sekme saklamasına yazılmaz; yenilemeden sonra yeniden okunur. */
  permissions?: readonly string[]
}

// Sekme saklaması yalnızca kimlik doğrulama alanlarını içerir; parola veya ekran verisi yazılmaz.
export type SessionStorageAccess = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

function sessionFields(session: SignedInSession): SignedInSession {
  const { accessToken, tokenType, role, expiresAt, username, passwordChangeRequired } = session
  const response: LoginResponse = passwordChangeRequired ? { accessToken, tokenType, role, expiresAt, passwordChangeRequired }
    : { accessToken, tokenType, role, expiresAt }
  return typeof username === 'string' && validUsername.test(username) ? { ...response, username } : response
}

// İstek katmanı ile React aynı bellek içi oturumu okur; opsiyonel sekme saklaması F5 sonrası geri yükler.
export function createAuthSession(storage: SessionStorageAccess | null = null, synthetic = false,
  isDemoSession?: (session: SignedInSession) => boolean, demoOriginalUsername?: (username: string) => string) {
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

  let snapshot: SessionSnapshot = { session: restoreSession(), notice: '', signIn: 0 }
  const listeners = new Set<() => void>()
  const deniedListeners = new Set<() => void>()

  function publish(session: SignedInSession | null, notice: string, permissions?: readonly string[]) {
    snapshot = { session, notice, signIn: snapshot.signIn + 1, permissions: session ? permissions : undefined }
    const stored = synthetic && demoOriginalUsername && session?.username
      ? { ...session, username: demoOriginalUsername(session.username) } : session
    if (storage && stored && canPersist(stored)) {
      try { storage.setItem(storedSessionKey, JSON.stringify(sessionFields(stored))) } catch { clearStoredSession() }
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
    update(session: SignedInSession | null, notice = '', permissions?: readonly string[]) { publish(session, notice, permissions) },
    // Oturum nesnesi aynı kalır: açık formlar ve servisler korunur, yalnızca yetkiye bağlı görünüm yenilenir.
    setPermissions(expected: SignedInSession, permissions: readonly string[]) {
      const current = snapshot.permissions
      if (snapshot.session !== expected || (current?.length === permissions.length
        && permissions.every((code, index) => code === current[index]))) return
      snapshot = { ...snapshot, permissions: [...permissions] }
      listeners.forEach(listener => listener())
    },
    // Sunucu bir isteği yetki nedeniyle reddederse izin listesi eskimiş olabilir.
    onDenied(listener: () => void) {
      deniedListeners.add(listener)
      return () => { deniedListeners.delete(listener) }
    },
    reportDenied(requestSnapshot: SessionSnapshot) {
      if (snapshot.session && snapshot.signIn === requestSnapshot.signIn) deniedListeners.forEach(listener => listener())
    },
    renameUsername(expected: SignedInSession | null, previous: string, next: string) {
      const active = snapshot.session
      const name = normalizeUsername(next)
      if (!active || active !== expected || hasSessionExpired(active) || active.username !== normalizeUsername(previous)
        || !validUsername.test(name)) return false
      // The server preserves the authenticated session when its username changes.
      active.username = name
      publish(active, snapshot.notice, snapshot.permissions)
      return true
    },
    /** The server reports whether the password is temporary (#341); the same sign-in continues either way. */
    setPasswordChangeRequired(expected: SignedInSession | null, required: boolean) {
      const active = snapshot.session
      if (!active || active !== expected || Boolean(active.passwordChangeRequired) === required) return
      if (required) active.passwordChangeRequired = true
      else delete active.passwordChangeRequired
      publish(active, snapshot.notice, snapshot.permissions)
    },
    // Önceki oturumdan geç dönen 401, yeni girişin belirtecini silemez.
    expire(requestSnapshot: SessionSnapshot) {
      if (snapshot.signIn === requestSnapshot.signIn && snapshot.session) {
        publish(null, t('Your session has expired. Sign in again.'))
      }
    },
  }
}

export type AuthSession = ReturnType<typeof createAuthSession>
