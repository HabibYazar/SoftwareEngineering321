import { t } from '../i18n/language.ts'

export const roles = ['Administrator', 'Receptionist', 'Physician', 'Nurse', 'PatientCareAssistant', 'LabTechnician', 'CleaningStaff', 'Doctor'] as const
export type Role = typeof roles[number]
export const physicianRoles = ['Physician', 'Doctor'] as const

export function isPhysicianRole(role: Role | null): boolean {
  return role === 'Physician' || role === 'Doctor'
}
export type LoginRequest = { username: string; password: string }
// passwordChangeRequired: the password is temporary (#341); only the change screen is shown until it is changed.
export type LoginResponse = { accessToken: string; tokenType: 'Bearer'; role: Role; expiresAt: string; passwordChangeRequired?: boolean }
// Gerçek girişte rolün güncel izin kodları da gelir; demo girişinde liste yoktur.
export type SignInResult = LoginResponse & { permissions?: readonly string[] }
export type PasswordChange = { currentPassword: string; newPassword: string }
export interface AuthService {
  login(credentials: LoginRequest): Promise<SignInResult>
  logout(accessToken: string): Promise<void>
  /** PUT /auth/password (#341). Missing where the server has no account store (demo). */
  changePassword?(accessToken: string, change: PasswordChange): Promise<void>
}
/** Why an own password change failed; the screen shows a message for each (#341). */
export class PasswordChangeError extends Error {
  readonly code: 'current' | 'rules' | 'session' | 'network' | 'server'
  constructor(code: PasswordChangeError['code']) {
    super({
      current: t('The current password is incorrect. Your password was not changed.'),
      rules: t('The new password does not meet the rules. Use 12 to 72 bytes and a password different from the current one.'),
      session: t('Your session has expired. Sign in again.'),
      network: t('Unable to reach the server. Check your connection and try again.'),
      server: t('The password could not be changed. Please try again later.'),
    }[code])
    this.name = 'PasswordChangeError'
    this.code = code
  }
}
export class AuthError extends Error {
  readonly code: 'invalid' | 'request' | 'forbidden' | 'pending' | 'network' | 'server' | 'response'
  constructor(code: AuthError['code']) {
    super({
      invalid: t('Invalid username or password.'),
      request: t('Unable to sign in. Please check your details and try again.'),
      forbidden: t('You do not have permission to sign in.'),
      pending: t('Staff sign-in is unavailable because the database is not configured.'),
      network: t('Unable to reach the server. Check your connection and try again.'),
      server: t('The sign-in service is unavailable. Please try again later.'),
      response: t('The server returned an unexpected response. Please try again later.'),
    }[code])
    this.name = 'AuthError'
    this.code = code
  }
}
// Accept only documented role identifiers and leave authorization to the server.
export function isLoginResponse(value: unknown): value is LoginResponse {
  if (!value || typeof value !== 'object') return false
  const data = value as Record<string, unknown>
  return typeof data.accessToken === 'string' && data.accessToken.trim().length > 0
    && !/\s/.test(data.accessToken) && data.tokenType === 'Bearer' && roles.some(role => role === data.role)
    && typeof data.expiresAt === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(data.expiresAt)
    && Number.isFinite(Date.parse(data.expiresAt))
    && (data.passwordChangeRequired === undefined || typeof data.passwordChangeRequired === 'boolean')
}
