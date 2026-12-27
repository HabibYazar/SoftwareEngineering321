import { hasSessionExpired, type AuthSession } from './session.ts'
import { roles, type Role } from './types.ts'

interface CurrentSession { role: Role; permissions: string[]; passwordChangeRequired?: boolean }

function isCurrentSession(value: unknown): value is CurrentSession {
  if (!value || typeof value !== 'object') return false
  const data = value as Record<string, unknown>
  return roles.some(role => role === data.role) && Array.isArray(data.permissions)
    && data.permissions.every(code => typeof code === 'string' && /^[A-Z][A-Z0-9_]*$/.test(code))
    && (data.passwordChangeRequired === undefined || typeof data.passwordChangeRequired === 'boolean')
}

// GET /auth/session: belirtecin sahibi ve rolünün matristeki o anki izinleri. Geçersiz yanıtta data null olur.
export async function readCurrentSession(accessToken: string, request: typeof fetch, signal: AbortSignal) {
  const response = await request('/api/v1/auth/session', {
    headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/json, application/problem+json' },
    cache: 'no-store', credentials: 'omit', redirect: 'error', signal,
  })
  let data: unknown = null
  if (response.status === 200) {
    try { data = await response.json() } catch { /* JSON olmayan yanıt geçersiz sayılır. */ }
  } else void response.body?.cancel().catch(() => {})
  return { status: response.status, data: isCurrentSession(data) ? data : null }
}

// Yönetici matrisi değiştirdiğinde menü ve sayfalar yeniden giriş yapmadan buna uyar. Liste sunucudan okunduysa true döner.
export async function refreshPermissions(session: AuthSession, request: typeof fetch = fetch, canceled?: AbortSignal): Promise<boolean> {
  const snapshot = session.getSnapshot()
  const active = snapshot.session
  if (!active || session.synthetic) return false
  if (hasSessionExpired(active)) { session.expire(snapshot); return false }
  try {
    const timeout = AbortSignal.timeout(15000)
    const { status, data } = await readCurrentSession(active.accessToken, request,
      canceled ? AbortSignal.any([canceled, timeout]) : timeout)
    if (canceled?.aborted) return false
    // Rol değişikliği oturumu sunucuda da sonlandırır.
    if (status === 401 || (data && data.role !== active.role)) session.expire(snapshot)
    else if (data) {
      session.setPermissions(active, data.permissions)
      if (data.passwordChangeRequired !== undefined) session.setPasswordChangeRequired(active, data.passwordChangeRequired)
      return true
    }
  } catch { /* Bağlantı hatasında son bilinen liste kalır; sunucu her isteği ayrıca denetler. */ }
  return false
}
