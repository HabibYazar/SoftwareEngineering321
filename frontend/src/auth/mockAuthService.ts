import { AuthError, type AuthService, type LoginResponse, type Role } from './types.ts'
import { normalizeUsername } from './username.ts'

// Bu hesaplar yalnızca geliştirme modundaki sentetik girişte kullanılır.
const accounts: Record<string, Role> = {
  'admin.demo': 'Administrator', 'reception.demo': 'Receptionist', 'doctor.demo': 'Physician',
  'nurse.demo': 'Nurse', 'care.demo': 'PatientCareAssistant', 'lab.demo': 'LabTechnician', 'cleaning.demo': 'CleaningStaff',
  'clinician.demo': 'Doctor',
}
const loginNames = new Map(Object.keys(accounts).map(name => [name, name]))
export const demoOriginalUsername = (username: string) => loginNames.get(username) ?? username

export function renameDemoLogin(previous: string | undefined, next: string) {
  if (previous === next) return true
  if (loginNames.has(next)) return false
  const original = previous && loginNames.get(previous)
  if (previous && original) {
    loginNames.delete(previous)
    loginNames.set(next, original)
  }
  return true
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
      const original = loginNames.get(normalizeUsername(username))
      const role = original ? accounts[original] : undefined
      if (!role || password !== 'DemoOnly!321') throw new AuthError('invalid')
      const accessToken = `demo-${crypto.randomUUID()}`
      return { accessToken, tokenType: 'Bearer', role, expiresAt: new Date(Date.now() + sessionLifetimeMs).toISOString() }
    },
    async logout() { await delay() },
  }
}
