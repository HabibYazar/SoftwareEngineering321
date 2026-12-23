import { t } from '../i18n/language.ts'
import parsePhoneNumber, { getCountries, getCountryCallingCode, type CountryCode, type PhoneNumber } from 'libphonenumber-js/max'

export type PhoneCountry = CountryCode | ''
export type PhoneField = 'phone' | 'relativePhone'
export const phoneCountryField = { phone: 'phoneCountry', relativePhone: 'relativePhoneCountry' } as const
export const defaultPhoneCountry = 'TR'
export const patientPhoneMessage = 'Enter a valid phone number for the selected country, or use its international calling code.'
const turkishMobileLength = 'Enter 11 digits for a Turkish mobile number, such as 0500 000 00 00, or use +90.'
const invalidCharacters = 'Use digits, spaces, hyphens, parentheses or a leading + in the phone number.'
const legacyPhoneError = 'Correct this saved phone number before saving.'
const legacyPhoneNotice = 'This saved number does not match current numbering rules. It will be kept unless you edit it.'
const maxPhoneLength = 32

const names = new Intl.DisplayNames(['en'], { type: 'region' })
export const phoneCountries = getCountries().map(code => ({
  code, label: code === 'TR' ? 'Türkiye' : names.of(code) ?? code, callingCode: getCountryCallingCode(code),
})).sort((a, b) => a.label.localeCompare(b.label, 'en'))

const callingCodeCounts = new Map<string, number>()
for (const { callingCode } of phoneCountries) {
  callingCodeCounts.set(callingCode, (callingCodeCounts.get(callingCode) ?? 0) + 1)
}

const startsInternationally = (value: string) => /^(?:\+|00)/.test(value.trimStart())
const withPlus = (value: string) => value.trim().replace(/^00\s*/, '+')
const apiPhoneFormat = /^\+?[0-9][0-9 ()-]{5,29}[0-9]$/
const inputCharacters = /^ *\+?[0-9 ()-]*$/

function parsePhone(value: string, country: PhoneCountry) {
  const shape = value.trim().replace(/\(\d+\)/g, '0')
  if (value.length > maxPhoneLength || !inputCharacters.test(value)
    || !/^\+?\d[\d -]*\d$/.test(shape) || /- *-/.test(shape)) return
  if (!country && !startsInternationally(value)) return
  if (country === 'TR' && !startsInternationally(value) && value.replace(/\D/g, '').length > 11) return
  const input = withPlus(value)
  const parsed = parsePhoneNumber(input, { defaultCountry: country || undefined, extract: false })
  // Uluslararası girişte arama kodundan sonra yanlışlıkla eklenen ulusal ön ek gibi rakamları atmayız.
  if (input.startsWith('+') && parsed?.number !== input.replace(/[^\d+]/g, '')) return
  return parsed
}

// Birden fazla ülkeye açık servis numaralarını ilk ülkeye bağlamayız.
function identifiedCountry(number: PhoneNumber): PhoneCountry {
  if (!number.country) return ''
  if (callingCodeCounts.get(number.countryCallingCode) === 1) return number.country
  const type = number.getType()
  return type === 'MOBILE' || type === 'FIXED_LINE' || type === 'FIXED_LINE_OR_MOBILE' ? number.country : ''
}

export function normalizePhone(value: string, country: PhoneCountry = defaultPhoneCountry) {
  const number = parsePhone(value, country)
  if (!number?.isValid() || !apiPhoneFormat.test(number.number)) return null
  if (startsInternationally(value)) return number.number
  const detected = identifiedCountry(number)
  if (!country || getCountryCallingCode(country) !== number.countryCallingCode || (detected && detected !== country)) return null
  return number.number
}

export function storedPhone(raw: string): { value: string; country: PhoneCountry } {
  const parsed = parsePhone(raw, defaultPhoneCountry)
  const country = parsed?.isValid() ? identifiedCountry(parsed) : ''
  if (country && parsed) return { value: parsed.formatNational(), country }
  const knownCountry = parsed && callingCodeCounts.get(parsed.countryCallingCode) === 1 ? parsed.country : undefined
  return { value: raw, country: knownCountry ?? (startsInternationally(raw) ? '' : defaultPhoneCountry) }
}

// Salt okunur ekranlar kayıtlı E.164 numarayı ülke bayrağıyla ve okunur aralıklarla gösterir (ör. +90 532 123 45 67).
export function displayPhone(raw: string): { text: string; country: PhoneCountry } {
  const parsed = parsePhone(raw, '')
  if (!parsed?.isValid()) return { text: raw, country: '' }
  return { text: parsed.formatInternational(), country: identifiedCountry(parsed) }
}

export function savedPhoneNotice(value: string, country: PhoneCountry, original?: string) {
  if (!original) return undefined
  const saved = storedPhone(original)
  if (value !== saved.value || country !== saved.country) return undefined
  if (!apiPhoneFormat.test(original)) return legacyPhoneError
  if (!normalizePhone(value, country)) return legacyPhoneNotice
  return undefined
}

export function validatePhone(value: string, country: PhoneCountry = defaultPhoneCountry, original?: string):
  { value: string; error?: never } | { value?: never; error: string } {
  if (original) {
    const saved = storedPhone(original)
    if (saved.value === value && saved.country === country) {
      // PUT tüm alanları taşır. Kullanıcı numarayı değiştirmediyse geçerli API biçimi aynen korunur.
      return apiPhoneFormat.test(original) ? { value: original } : { error: t(legacyPhoneError) }
    }
  }
  if (!value.trim()) return { error: t('This field is required.') }
  if (value.length > maxPhoneLength) return { error: t('Use {0} characters or fewer.', 32) }
  if (!inputCharacters.test(value)) return { error: t(invalidCharacters) }
  const normalized = normalizePhone(value, country)
  if (normalized) return { value: normalized }
  const digits = value.replace(/\D/g, '')
  return { error: country === 'TR' && !startsInternationally(value) && digits.startsWith('05') && digits.length !== 11
    ? t(turkishMobileLength) : t(patientPhoneMessage) }
}

function formatTurkishMobile(digits: string) {
  return [digits.slice(0, 4), digits.slice(4, 7), digits.slice(7, 9), digits.slice(9)].filter(Boolean).join(' ')
}

export function editPhone(previous: string, raw: string, caret: number, country: PhoneCountry, inputType?: string):
  { value: string; caret: number; country: PhoneCountry; error?: string } {
  if (!inputCharacters.test(raw)) return { value: raw, caret, country, error: t(invalidCharacters) }
  if (raw.length > maxPhoneLength) return { value: raw, caret, country, error: t('Use {0} characters or fewer.', 32) }
  if (startsInternationally(raw)) {
    const parsed = parsePhone(raw, country)
    if (!parsed?.isValid()) return { value: raw, caret, country }
    const detected = identifiedCountry(parsed)
    const matchingCountry = country && getCountryCallingCode(country) === parsed.countryCallingCode ? country : ''
    if (detected && inputType === 'insertFromPaste') {
      const value = parsed.formatNational()
      return { value, caret: value.length, country: detected }
    }
    return { value: raw, caret, country: detected || matchingCountry }
  }
  // Kısmi veya hatalı noktalama aynen ekranda kalır. Türk mobil girişinde mevcut boşluk davranışı korunur.
  if (country !== 'TR' || !/^[0-9 ]*$/.test(raw)) return { value: raw, caret, country }
  let digits = raw.replace(/ /g, '')
  if (digits !== '0' && !digits.startsWith('05')) return { value: raw, caret, country }
  let before = raw.slice(0, caret).replace(/ /g, '').length
  if (digits.length > 11) return { value: raw, caret, country, error: turkishMobileLength }
  if (raw.length + 1 === previous.length && digits === previous.replace(/ /g, '')) {
    if (inputType === 'deleteContentBackward' && before > 0) {
      before -= 1
      digits = digits.slice(0, before) + digits.slice(before + 1)
    } else if (inputType === 'deleteContentForward') {
      digits = digits.slice(0, before) + digits.slice(before + 1)
    }
  }
  const value = formatTurkishMobile(digits)
  let position = 0
  while (before > 0 && position < value.length) {
    if (/\d/.test(value[position])) before -= 1
    position += 1
  }
  return { value, caret: position, country }
}
