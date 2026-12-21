import { isIntegrationPending, readApiProblem } from '../apiProblem.ts'
import { hasSessionExpired, type AuthSession } from './session.ts'
import { AuthError, isLoginResponse, type AuthService } from './types.ts'

export async function verifyRestoredHttpSession(session: AuthSession, request: typeof fetch = fetch) {
  const snapshot = session.getSnapshot()
  const active = snapshot.session
  if (!active) return

  // The read-only departments endpoint distinguishes a rejected token (401) from a valid
  // session without directory permission (403 ACCESS_DENIED). It returns no patient data.
  const signal = AbortSignal.timeout(15000)
  try {
    const response = await request('/api/v1/departments', {
      headers: { Authorization: `Bearer ${active.accessToken}`, Accept: 'application/json, application/problem+json' },
      cache: 'no-store', credentials: 'omit', redirect: 'error', signal,
    })
    const valid = response.status === 200
      ? response.headers.get('Content-Type')?.split(';', 1)[0].trim() === 'application/json'
      : response.status === 403 && (await readApiProblem(response, signal))?.code === 'ACCESS_DENIED'
    void response.body?.cancel().catch(() => {})
    if (valid && !signal.aborted && !hasSessionExpired(active)) {
      session.setDirectoryAccess(active, response.status === 200)
      return
    }
  } catch { /* Do not expose protected pages if verification is unavailable. */ }
  session.expire(snapshot)
}

// /api/v1/auth/login kullanıcı adı ve parola alır. Yanıttan rol, Bearer token ve bitiş zamanı doğrulanır.
export function createHttpAuthService(request: typeof fetch = fetch): AuthService {
  async function post(path: string, init: RequestInit): Promise<Response> {
    try {
      return await request(`/api/v1/auth/${path}`, {
        ...init, method: 'POST', cache: 'no-store', credentials: 'omit', signal: AbortSignal.timeout(15000),
      })
    } catch { throw new AuthError('network') }
  }
  return {
    async login(credentials) {
      const response = await post('login', {
        headers: { 'Content-Type': 'application/json', Accept: 'application/json, application/problem+json' }, body: JSON.stringify(credentials),
      })
      if (response.status === 401) throw new AuthError('invalid')
      if (response.status === 400) throw new AuthError('request')
      if (response.status === 403) throw new AuthError('forbidden')
      if (await isIntegrationPending(response)) throw new AuthError('pending')
      if (response.status !== 200) throw new AuthError('server')
      let data: unknown
      try { data = await response.json() } catch { throw new AuthError('response') }
      if (!isLoginResponse(data) || hasSessionExpired(data)) throw new AuthError('response')
      return data
    },
    // POST /api/v1/auth/logout geçerli tokenı iptal eder. 401, tokenın artık geçerli olmadığını belirtir.
    async logout(accessToken) {
      const response = await post('logout', { headers: { Authorization: `Bearer ${accessToken}` } })
      if (response.status !== 204 && response.status !== 401) throw new AuthError('server')
    },
  }
}
