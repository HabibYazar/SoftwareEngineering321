// Zamanlar UTC olarak saklanır ve hastanenin saat dilimiyle gösterilir. Biçim her ekranda aynıdır: 21 Dec 2026, 14:35.
export const hospitalTimeZone = 'Europe/Istanbul'

const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const parts = new Intl.DateTimeFormat('en-GB', {
  timeZone: hospitalTimeZone, year: 'numeric', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit',
  hourCycle: 'h23', timeZoneName: 'longOffset',
})

type Moment = string | number | Date

function read(value: Moment) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return null
  return Object.fromEntries(parts.formatToParts(date).map(part => [part.type, part.value]))
}

const day = (part: Record<string, string>) => Number(part.day) + ' ' + months[Number(part.month) - 1] + ' ' + part.year

export function formatDate(value: Moment) {
  const part = read(value)
  return part ? day(part) : String(value)
}

export function formatTime(value: Moment) {
  const part = read(value)
  return part ? part.hour + ':' + part.minute : String(value)
}

export function formatDateTime(value: Moment) {
  const part = read(value)
  return part ? day(part) + ', ' + part.hour + ':' + part.minute : String(value)
}

// Denetim kaydı: saniye ve UTC farkıyla kesin zaman. Örnek: 21 Dec 2026, 14:35:20 (UTC+03:00)
export function formatTimestamp(value: Moment) {
  const part = read(value)
  if (!part) return String(value)
  const offset = part.timeZoneName.replace('GMT', '') || '+00:00'
  return day(part) + ', ' + part.hour + ':' + part.minute + ':' + part.second + ' (UTC' + offset + ')'
}

// Takvim günü (YYYY-AA-GG) saat diliminden bağımsızdır.
export function formatDay(value: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value)
  return match ? Number(match[3]) + ' ' + months[Number(match[2]) - 1] + ' ' + match[1] : value
}

export function formatShortDay(value: string) {
  const match = /^\d{4}-(\d{2})-(\d{2})/.exec(value)
  return match ? Number(match[2]) + ' ' + months[Number(match[1]) - 1] : value
}

export function hospitalToday(now: Moment = Date.now()) {
  const part = read(now)!
  return part.year + '-' + part.month.padStart(2, '0') + '-' + part.day.padStart(2, '0')
}

export function formatDuration(minutes: number) {
  const hours = Math.floor(minutes / 60)
  const rest = Math.round(minutes % 60)
  return rest ? (hours ? hours + ' h ' : '') + rest + ' min' : hours + ' h'
}
