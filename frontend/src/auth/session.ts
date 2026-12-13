import { isLoginResponse, type LoginResponse } from './types.ts'

// Tarih, sunucunun verdiği mutlak bitiş anıdır. Sunucu yetki denetimi ayrıca yürür.
export function hasSessionExpired(session: LoginResponse, now = Date.now()): boolean {
  const expiresAt = Date.parse(session.expiresAt)
  return !Number.isFinite(expiresAt) || expiresAt <= now
}

interface SessionSnapshot {
  session: LoginResponse | null
  notice: string
}

// Yalnızca gerçek HTTP oturumları için çağıran tarafından sağlanan sessionStorage kullanılır.
// Token yerel diskte uzun süreli tutulmaz; sekme oturumu bitince tarayıcı tarafından temizlenir.
type SessionStorageAccess = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>
const storedSessionKey = 'hms.community.session.v1'

function restoreSession(storage: SessionStorageAccess | null): LoginResponse | null {
  if (!storage) return null
  try {
    const raw = storage.getItem(storedSessionKey)
    if (!raw) return null
    const value: unknown = JSON.parse(raw)
    if (isLoginResponse(value) && !hasSessionExpired(value)) return value
    storage.removeItem(storedSessionKey)
  } catch {
    // Gizli mod, engellenen depolama veya bozuk JSON giriş ekranını kilitlememeli.
    try { storage.removeItem(storedSessionKey) } catch { /* storage unavailable */ }
  }
  return null
}

// İstek katmanı ile React aynı bellek içi oturumu okur; opsiyonel sekme saklaması F5 sonrası geri yükler.
export function createAuthSession(storage: SessionStorageAccess | null = null) {
  let snapshot: SessionSnapshot = { session: restoreSession(storage), notice: '' }
  const listeners = new Set<() => void>()

  function update(session: LoginResponse | null, notice = '') {
    snapshot = { session, notice }
    if (storage) {
      try {
        if (session && !hasSessionExpired(session)) storage.setItem(storedSessionKey, JSON.stringify(session))
        else storage.removeItem(storedSessionKey)
      } catch { /* Storage unavailable; in-memory login still works. */ }
    }
    listeners.forEach(listener => listener())
  }

  return {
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