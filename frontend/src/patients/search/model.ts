import { t } from '../../i18n/language.ts'
import type { PatientSummary } from '../recentPatients.ts'
import type { Patient } from '../types.ts'
import { nationalIdPattern } from '../validation.ts'

export type SearchMode = 'nationalId' | 'name'
export type PatientQuery = { mode: SearchMode; value: string }

export interface PatientSearchService {
  // Sadece açık demo servisinde bulunur. Gerçek HTTP servisi genel liste isteği üretmez.
  listDemoPatients?(): PatientSummary[]
  search(query: PatientQuery, accessToken: string | null, signal?: AbortSignal): Promise<Patient[]>
}

export const patientNameLimit = 150

function nameTokens(value: string) {
  return value.trim().split(/\s+/u).filter(Boolean)
}

// The current PostgreSQL name search returns all substring matches. Every token-prefix
// match must also contain this anchor; applying the prefix filter to that response is complete.
export function patientPrefixSearch(value: string) {
  const parts = nameTokens(value).sort((a, b) => b.length - a.length)
  const prefixes = parts.map(part => part.toLocaleLowerCase('tr-TR'))
  return {
    anchor: parts[0] ?? '',
    matches(patient: Pick<Patient, 'firstName' | 'lastName'>) {
      const tokens = nameTokens(`${patient.firstName} ${patient.lastName}`.toLocaleLowerCase('tr-TR'))
      return prefixes.every(prefix => {
        const match = tokens.findIndex(token => token.startsWith(prefix))
        if (match === -1) return false
        tokens.splice(match, 1)
        return true
      })
    },
  }
}

// Tek mod her istekte yalnızca bir parametre üretir. Kimlik metin kalır ve baştaki sıfırlar korunur.
export function validatePatientQuery(mode: SearchMode, input: string): { query: PatientQuery } | { error: string } {
  const value = input.trim()
  if (mode === 'nationalId' && !nationalIdPattern.test(value)) {
    return { error: t('Enter a national ID (T.C. Kimlik No) with exactly 11 digits.') }
  }
  if (mode === 'name' && !value) return { error: t('Enter a patient name or part of a name.') }
  if (mode === 'name' && value.length > patientNameLimit) return { error: t('Use 150 characters or fewer.') }
  return { query: { mode, value } }
}

const messages = {
  invalid: 'The server rejected the search. Check the search criteria and try again.',
  unauthorized: 'Your session is missing or expired. Sign in again before searching.',
  forbidden: 'You do not have permission to search patients.',
  pending: 'Patient search is unavailable because the database is not configured.',
  server: 'Patient search is temporarily unavailable.',
  network: 'Could not reach the server. Check your connection and try again.',
  response: 'The server returned an unexpected patient search response.',
}

export class PatientSearchError extends Error {
  readonly code: keyof typeof messages

  // Arayüz, hasta bilgisi içerebilecek ham sunucu hata metni yerine sabit mesaj kullanır.
  constructor(code: keyof typeof messages) {
    super(t(messages[code]))
    this.name = 'PatientSearchError'
    this.code = code
  }
}
