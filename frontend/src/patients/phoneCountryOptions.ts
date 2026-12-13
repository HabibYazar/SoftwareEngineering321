import { phoneCountries, type PhoneCountry } from './phoneNumbers.ts'

export interface PhoneCountryOption {
  code: PhoneCountry
  label: string
  callingCode: string
  search: string
}

// Arama büyük/küçük harf ve Türkçe aksanlardan bağımsızdır: "turkiye", "Türkiye" ve "TÜRKİYE" aynı sonucu verir.
export function foldSearchText(text: string) {
  return text.toLocaleLowerCase('tr-TR').normalize('NFD').replace(/\p{Diacritic}/gu, '').replace(/ı/g, 'i')
}

const turkishNames = new Intl.DisplayNames(['tr'], { type: 'region' })

export const internationalPhoneOption: PhoneCountryOption = {
  code: '', label: 'International number', callingCode: '', search: foldSearchText('international uluslararası'),
}

// Türkiye varsayılan ülke olduğu için listenin başında durur. Diğer ülkeler mevcut İngilizce sıralamayı korur.
export const phoneCountryOptions: PhoneCountryOption[] = [
  internationalPhoneOption,
  ...[...phoneCountries].sort((a, b) => Number(b.code === 'TR') - Number(a.code === 'TR')).map(country => ({
    ...country,
    search: foldSearchText([country.label, turkishNames.of(country.code) ?? '', country.code].join(' ')),
  })),
]

export function phoneCountryOption(code: PhoneCountry) {
  return phoneCountryOptions.find(option => option.code === code) ?? internationalPhoneOption
}

// "+90" veya "90" arama kodunun başıyla, diğer girdiler İngilizce/Türkçe ülke adı ya da ISO koduyla eşleşir.
export function filterPhoneCountries(query: string) {
  const trimmed = query.trim()
  if (!trimmed) return phoneCountryOptions
  if (/^\+?[\d\s]+$/.test(trimmed)) {
    const digits = trimmed.replace(/\D/g, '')
    return phoneCountryOptions.filter(option => option.callingCode && option.callingCode.startsWith(digits))
  }
  const folded = foldSearchText(trimmed)
  return phoneCountryOptions.filter(option => option.search.includes(folded))
}
