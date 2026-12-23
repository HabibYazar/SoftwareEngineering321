import { t } from '../i18n/language.ts'
import { formatDateOnly, isDateOnly, localDateValue } from '../components/dateOnly.ts'
import { isSupportedGender } from './formOptions.ts'
import { defaultPhoneCountry, validatePhone, type PhoneCountry, type PhoneField } from './phoneNumbers.ts'
import { conditionLevels, type ConditionLevel, type NewPatient, type Patient } from './types.ts'

// Uzunluk sınırları OpenAPI'den gelir ve hem form hem yanıt doğrulamasında kullanılır.
export const fieldLimits = {
  firstName: 100,
  lastName: 100,
  gender: 40,
  phone: 32,
  address: 500,
  relativeFullName: 150,
  relativeRelationship: 80,
  relativePhone: 32,
} as const

export type PatientDetailsDraft = Omit<NewPatient, 'nationalId' | 'conditionLevel' | 'relativeInformation'> & {
  conditionLevel: ConditionLevel | ''
  relativeFullName: string
  relativeRelationship: string
  relativePhone: string
  phoneCountry: PhoneCountry
  relativePhoneCountry: PhoneCountry
}
export type PatientDetailsField = Exclude<keyof PatientDetailsDraft, 'phoneCountry' | 'relativePhoneCountry'>
export type PatientDetailsErrors = Partial<Record<PatientDetailsField, string>>
export type RegistrationDraft = PatientDetailsDraft & Pick<NewPatient, 'nationalId'>
export type RegistrationField = keyof RegistrationDraft
export type RegistrationErrors = Partial<Record<RegistrationField, string>>

export const emptyRegistration: RegistrationDraft = {
  firstName: '', lastName: '', nationalId: '', dateOfBirth: '', gender: '', phone: '', address: '',
  conditionLevel: '', relativeFullName: '', relativeRelationship: '', relativePhone: '',
  phoneCountry: defaultPhoneCountry, relativePhoneCountry: defaultPhoneCountry,
}

const patientTextFields = ['firstName', 'lastName', 'gender', 'phone', 'address'] as const
const relativeFields = ['relativeFullName', 'relativeRelationship'] as const
// Arama ve API yanıtları eski kayıtların 11 haneli kimliklerini kabul etmeye devam eder.
export const nationalIdPattern = /^[0-9]{11}$/

// Sağlama yalnızca yeni kayıt içindir. Kurallar numaranın matematiksel yapısını denetler.
export function validateTurkishNationalId(value: string): string | undefined {
  if (value.length !== 11 || !nationalIdPattern.test(value)) {
    return t('Enter exactly 11 digits (0–9) without spaces or other characters.')
  }
  if (value[0] === '0') return t('The first digit of the national ID cannot be zero.')

  const [first, second, third, fourth, fifth, sixth, seventh, eighth, ninth, tenth, eleventh] = Array.from(value, Number)
  const oddSum = first + third + fifth + seventh + ninth
  const evenSum = second + fourth + sixth + eighth
  const weighted = oddSum * 7 - evenSum
  // JavaScript kalan işlemi negatif olabilir. Onuncu haneyi 0–9 aralığına taşırız.
  if (((weighted % 10) + 10) % 10 !== tenth) return t('The 10th digit of the national ID is incorrect.')
  if ((oddSum + evenSum + tenth) % 10 !== eleventh) return t('The 11th digit of the national ID is incorrect.')
}
// Kayıt ve düzenleme için PostgreSQL hasta servisinin kabul ettiği en erken tarih.
export const earliestPatientBirthDate = '1900-01-01'
const uuidPattern = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i

function isConditionLevel(value: unknown): value is ConditionLevel {
  return conditionLevels.some(level => level === value)
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function isValidText(value: unknown, limit: number) {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= limit
}

function validateText(draft: PatientDetailsDraft, errors: PatientDetailsErrors, field: keyof typeof fieldLimits) {
  const value = draft[field].trim()
  if (!value) errors[field] = t('This field is required.')
  else if (value.length > fieldLimits[field]) errors[field] = t('Use {0} characters or fewer.', fieldLimits[field])
  else if (field === 'gender' && !isSupportedGender(draft.gender)) errors.gender = t('Choose a supported gender option.')
}

// Kayıt ve düzenleme aynı kişi ve yakın alanlarını doğrular. Kimlik numarası bu aşamaya dahil değildir.
export function validatePatientDetails(draft: PatientDetailsDraft, includeRelative: boolean,
  savedPhones: Partial<Record<PhoneField, string>> = {}):
  { payload: Omit<NewPatient, 'nationalId'> } | { errors: PatientDetailsErrors } {
  const errors: PatientDetailsErrors = {}
  const level = isConditionLevel(draft.conditionLevel) ? draft.conditionLevel : null
  const withRelative = level === 'ADVANCED' || includeRelative

  patientTextFields.forEach(field => { if (field !== 'phone') validateText(draft, errors, field) })
  if (!isDateOnly(draft.dateOfBirth)) errors.dateOfBirth = t('Enter a valid date of birth.')
  else if (draft.dateOfBirth < earliestPatientBirthDate) errors.dateOfBirth = t('Date of birth must be on or after {0}.', formatDateOnly(earliestPatientBirthDate))
  else if (draft.dateOfBirth > localDateValue()) errors.dateOfBirth = t('Date of birth cannot be in the future.')
  if (!level) errors.conditionLevel = t('Choose a condition level.')
  if (withRelative) relativeFields.forEach(field => validateText(draft, errors, field))

  const phone = validatePhone(draft.phone, draft.phoneCountry, savedPhones.phone)
  const relativePhone = withRelative ? validatePhone(draft.relativePhone, draft.relativePhoneCountry, savedPhones.relativePhone) : undefined
  if (phone.error) errors.phone = phone.error
  if (relativePhone?.error) errors.relativePhone = relativePhone.error
  if (!level || phone.value === undefined || Object.keys(errors).length) return { errors }

  const payload: Omit<NewPatient, 'nationalId'> = {
    firstName: draft.firstName.trim(),
    lastName: draft.lastName.trim(),
    dateOfBirth: draft.dateOfBirth,
    gender: draft.gender.trim(),
    phone: phone.value,
    address: draft.address.trim(),
    conditionLevel: level,
  }
  if (relativePhone?.value !== undefined) {
    payload.relativeInformation = {
      fullName: draft.relativeFullName.trim(),
      relationship: draft.relativeRelationship.trim(),
      phone: relativePhone.value,
    }
  }
  return { payload }
}

// Yalnızca yeni hasta kaydında kimlik numarası ayrı bir giriş olarak doğrulanır.
export function validateRegistration(draft: RegistrationDraft, includeRelative: boolean):
  { payload: NewPatient } | { errors: RegistrationErrors } {
  const details = validatePatientDetails(draft, includeRelative)
  const nationalIdError = validateTurkishNationalId(draft.nationalId)
  if (nationalIdError) {
    return { errors: { ...('errors' in details ? details.errors : {}), nationalId: nationalIdError } }
  }
  if ('errors' in details) return details
  return { payload: { ...details.payload, nationalId: draft.nationalId } }
}

// Profil bağlantıları ve hasta yanıtları aynı UUID biçimini kullanır.
export function isPatientId(value: unknown): value is string {
  return typeof value === 'string' && uuidPattern.test(value)
}

// Hasta yanıtında kimliği, zorunlu alanları ve koşula bağlı yakın bilgisini birlikte doğrular.
export function isPatient(value: unknown): value is Patient {
  if (!isRecord(value)
    || !isPatientId(value.id)
    || (value.version !== undefined && (typeof value.version !== "number" || !Number.isSafeInteger(value.version) || value.version < 0))
    || typeof value.nationalId !== 'string' || !nationalIdPattern.test(value.nationalId)
    || !isDateOnly(value.dateOfBirth) || value.dateOfBirth < earliestPatientBirthDate || !isConditionLevel(value.conditionLevel)
    || !patientTextFields.every(field => isValidText(value[field], fieldLimits[field]))) return false

  const relative = value.relativeInformation
  if (relative === undefined) return value.conditionLevel !== 'ADVANCED'
  return isRecord(relative)
    && isValidText(relative.fullName, fieldLimits.relativeFullName)
    && isValidText(relative.relationship, fieldLimits.relativeRelationship)
    && isValidText(relative.phone, fieldLimits.relativePhone)
}
