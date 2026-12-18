import { createAuthorizedRequest } from '../../auth/authorizedRequest'
import { hasPermission, type Permission } from '../../auth/permissions'
import { mockEnabled } from '../../auth/service'
import { hasSessionExpired, type AuthSession } from '../../auth/session'
import { createHttpPatientProfileService } from './httpProfileService'
import { PatientProfileError, type PatientProfileService } from './model'

export const patientProfileMockEnabled = mockEnabled && import.meta.env.DEV && import.meta.env.VITE_PATIENT_PROFILE_MOCK === 'true'

// Profil demosu yalnızca açık geliştirme ayarıyla seçilir. HTTP hatası seçimi değiştirmez.
export async function createPatientProfileService(session: AuthSession, request: typeof fetch = fetch): Promise<PatientProfileService> {
  if (patientProfileMockEnabled) {
    const [{ createMockPatientProfileService }, { sharedMockPatientStore }] = await Promise.all([
      import('./mockProfileService'), import('../mockPatientStore'),
    ])
    const service = createMockPatientProfileService(sharedMockPatientStore)

    function requirePermission(token: string | null, permission: Permission) {
      const active = session.getSnapshot().session
      if (!active || active.accessToken !== token || hasSessionExpired(active)) throw new PatientProfileError('unauthorized')
      if (!hasPermission(active.role, permission)) throw new PatientProfileError('forbidden')
    }

    return {
      canUpdate: service.canUpdate,
      async load(id, token, signal) {
        requirePermission(token, 'viewPatientProfiles')
        return service.load(id, token, signal)
      },
      async update(id, changes, token, signal) {
        requirePermission(token, 'editPatients')
        return service.update(id, changes, token, signal)
      },
    }
  }

  const read = createAuthorizedRequest(session, 'viewPatientProfiles', request)
  const write = createAuthorizedRequest(session, 'editPatients', request)
  return createHttpPatientProfileService((input, init) => {
    if (init?.method === 'GET') return read(input, init)
    if (init?.method === 'PUT') return write(input, init)
    return Promise.resolve(new Response(null, { status: 403 }))
  })
}
