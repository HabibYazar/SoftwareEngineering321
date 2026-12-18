import { mockEnabled } from '../../auth/service'
import { createHttpPatientSearchService } from './httpSearchService'
import type { PatientSearchService } from './model'

export const patientSearchMockEnabled = mockEnabled && import.meta.env.DEV && import.meta.env.VITE_PATIENT_SEARCH_MOCK === 'true'

// Servis başlangıçta seçilir. HTTP hatası geliştirme demosuna geçiş yapmaz.
export async function createPatientSearchService(request: typeof fetch): Promise<PatientSearchService> {
  if (mockEnabled && import.meta.env.DEV && import.meta.env.VITE_PATIENT_SEARCH_MOCK === 'true') {
    const { createMockPatientSearchService } = await import('./mockSearchService')
    return createMockPatientSearchService()
  }
  return createHttpPatientSearchService(request)
}
