import { isIntegrationPending } from '../apiProblem.ts'
import { readCurrentSession } from './currentSession.ts'
import { hasSessionExpired, type AuthSession } from './session.ts'
import { AuthError, isLoginResponse, PasswordChangeError, type AuthService } from './types.ts'

export async function verifyRestoredHttpSession(session: AuthSession, request: typeof fetch = fetch) {
  const snapshot = session.getSnapshot()
  const active = snapshot.session
  if (!active) return

  // The session operation needs no permission. It rejects an invalid token (401) and returns
  // the current permissions of the role, from which the menu is built. No patient data.
  const signal = AbortSignal.timeout(15000)
  try {
    const { data } = await readCurrentSession(active.accessToken, request, signal)
    if (data?.role === active.role && !signal.aborted && !hasSessionExpired(active)) {
      session.setPermissions(active, data.permissions)
      // #341: a reload while the password is temporary shows the change screen again.
      if (data.passwordChangeRequired !== undefined) session.setPasswordChangeRequired(active, data.passwordChangeRequired)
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
      const { accessToken, role } = data
      let failure: AuthError['code'] = 'server'
      try {
        const current = await readCurrentSession(accessToken, request, AbortSignal.timeout(15000))
        if (current.data?.role === role) return { ...data, permissions: current.data.permissions }
      } catch { failure = 'network' }
      // İzinler okunamadıysa menü kurulamaz; açılan oturum sunucuda bırakılmaz.
      await post('logout', { headers: { Authorization: `Bearer ${accessToken}` } }).catch(() => {})
      throw new AuthError(failure)
    },
    // PUT /api/v1/auth/password (#341): own password change. The passwords go only into the request body.
    async changePassword(accessToken, change) {
      let response: Response
      try {
        response = await request('/api/v1/auth/password', {
          method: 'PUT', cache: 'no-store', credentials: 'omit', signal: AbortSignal.timeout(15000),
          headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json',
            Accept: 'application/json, application/problem+json' },
          body: JSON.stringify(change),
        })
      } catch { throw new PasswordChangeError('network') }
      if (response.status === 204) return
      let code: unknown
      try { code = (await response.json() as { code?: unknown }).code } catch { /* No problem body. */ }
      if (response.status === 400) throw new PasswordChangeError(code === 'CURRENT_PASSWORD_INVALID' ? 'current' : 'rules')
      if (response.status === 401) throw new PasswordChangeError('session')
      throw new PasswordChangeError('server')
    },
    // POST /api/v1/auth/logout geçerli tokenı iptal eder. 401, tokenın artık geçerli olmadığını belirtir.
    async logout(accessToken) {
      const response = await post('logout', { headers: { Authorization: `Bearer ${accessToken}` } })
      if (response.status !== 204 && response.status !== 401) throw new AuthError('server')
    },
  }
}
