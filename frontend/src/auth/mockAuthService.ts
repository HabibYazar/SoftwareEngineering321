import { AuthError, type AuthService, type LoginResponse, type Role } from './types.ts'

// Bu hesaplar yalnızca geliştirme modundaki sentetik girişte kullanılır.
const accounts: Record<string, Role> = {
  'admin.demo': 'Administrator', 'reception.demo': 'Receptionist', 'doctor.demo': 'Physician',
  'nurse.demo': 'Nurse', 'care.demo': 'PatientCareAssistant', 'lab.demo': 'LabTechnician', 'cleaning.demo': 'CleaningStaff',
}
const sessionLifetimeMs = 8 * 60 * 60 * 1000
const demoToken = /^demo-[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/

export function isStoredDemoSession({ username, role, accessToken, expiresAt }: LoginResponse & { username?: string }) {
  return typeof username === 'string' && Object.hasOwn(accounts, username) && accounts[username] === role
    && demoToken.test(accessToken) && Date.parse(expiresAt) <= Date.now() + sessionLifetimeMs
}

export function createMockAuthService(delayMs = 450): AuthService {
  const delay = () => new Promise(resolve => setTimeout(resolve, delayMs))
  return {
    async login({ username, password }) {
      await delay()
      const role = Object.hasOwn(accounts, username) ? accounts[username] : undefined
      if (!role || password !== 'DemoOnly!321') throw new AuthError('invalid')
      const accessToken = `demo-${crypto.randomUUID()}`
      return { accessToken, tokenType: 'Bearer', role, expiresAt: new Date(Date.now() + sessionLifetimeMs).toISOString() }
    },
    async logout() { await delay() },
  }
}
