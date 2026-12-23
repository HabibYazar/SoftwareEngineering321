// 24 saatlik "SS:DD" değerleri. Boş metin, saatin henüz tamamlanmadığını belirtir.
export const two = (value: number) => String(value).padStart(2, '0')

/** Yazılırken okunan saat: "09:30", "9.30" veya "0930". Eksik veya geçersiz metin boş döner. */
export function typedTime(text: string) {
  const match = /^(\d{1,2})[:.](\d{2})$/.exec(text.trim()) ?? /^(\d{2})(\d{2})$/.exec(text.trim())
  return match && Number(match[1]) < 24 && Number(match[2]) < 60 ? match[1].padStart(2, '0') + ':' + match[2] : ''
}

/** Alandan çıkınca kısa yazımlar da tamamlanır: "9" 09:00, "930" 09:30 olur. */
export function finishedTime(text: string) {
  const short = text.trim()
  if (/^\d{1,2}$/.test(short)) return typedTime(short + ':00')
  if (/^\d{3}$/.test(short)) return typedTime(short[0] + ':' + short.slice(1))
  return typedTime(short)
}

export const hourOptions = Array.from({ length: 24 }, (_, hour) => two(hour))

/** Ekranın dakika aralığı. Elle girilmiş ara dakika da listede kalır; açılan pencere onu sessizce yuvarlamaz. */
export function minuteOptions(step: number, current = '') {
  const options = Array.from({ length: Math.ceil(60 / step) }, (_, index) => two(index * step))
  return !current || options.includes(current) ? options : [...options, current].sort()
}

/** Klavye oklarıyla saat veya dakika bir adım değişir; gün içinde başa sarar. */
export function stepTime(value: string, part: 'hour' | 'minute', by: 1 | -1, step: number) {
  const [hour, minute] = value.split(':').map(Number)
  if (part === 'hour') return two((hour + by + 24) % 24) + ':' + two(minute)
  const next = by > 0 ? Math.floor(minute / step) * step + step : Math.ceil(minute / step) * step - step
  return two(hour) + ':' + two((next + 60) % 60)
}
