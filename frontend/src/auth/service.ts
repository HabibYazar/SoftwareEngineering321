import { createHttpAuthService, verifyRestoredHttpSession } from './httpAuthService'
import { createAuthSession, type AuthSession, type SessionStorageAccess } from './session'
import type { AuthService } from './types'

export const mockEnabled = import.meta.env.DEV && import.meta.env.VITE_AUTH_MOCK === 'true'
export async function initializeAuth(storage: SessionStorageAccess | null): Promise<{ authService: AuthService; session: AuthSession }> {
  // Vite eliminates this branch and the mock module from production builds.
  if (mockEnabled) {
    const { createMockAuthService, isStoredDemoSession, demoOriginalUsername } = await import('./mockAuthService')
    return { authService: createMockAuthService(), session: createAuthSession(storage, true, isStoredDemoSession, demoOriginalUsername) }
  }
  const session = createAuthSession(storage)
  await verifyRestoredHttpSession(session)
  return { authService: createHttpAuthService(), session }
}
