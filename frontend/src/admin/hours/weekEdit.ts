import { workingDays, type WorkingHours } from '../../sprintWorkflows/model.ts'

type Day = WorkingHours['day']
// Haftalık takvimin saf hesapları. Sunucu saatleri çeyrek saatlik HH:mm olarak tutar; en geç bitiş 23:45'tir.
export const LAST = 1425
export const STEP = 15
export const minutes = (value: string) => Number(value.slice(0, 2)) * 60 + Number(value.slice(3)) || 0
export const clockOf = (value: number) => String(Math.floor(value / 60)).padStart(2, '0') + ':' + String(value % 60).padStart(2, '0')
export const lengthOf = (range: WorkingHours) => Math.max(0, minutes(range.end) - minutes(range.start))
const limit = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))
const quarter = (value: number) => Math.round(value / STEP) * STEP
const replace = (ranges: WorkingHours[], index: number, next: WorkingHours) => ranges.map((range, i) => i === index ? next : range)

/** Bloğu saatte, istenirse başka güne taşır. Süresi değişmez. */
export function moveRange(ranges: WorkingHours[], index: number, by: number, day: Day = ranges[index].day) {
  const range = ranges[index], length = lengthOf(range)
  const start = limit(quarter(minutes(range.start) + by), 0, LAST - length)
  return replace(ranges, index, { day, start: clockOf(start), end: clockOf(start + length) })
}

/** Bir kenarı sürükler. Blokta en az bir çeyrek saat kalır. */
export function resizeRange(ranges: WorkingHours[], index: number, edge: 'start' | 'end', by: number) {
  const range = ranges[index], start = minutes(range.start), end = minutes(range.end)
  return replace(ranges, index, edge === 'start'
    ? { ...range, start: clockOf(limit(quarter(start + by), 0, end - STEP)) }
    : { ...range, end: clockOf(limit(quarter(end + by), start + STEP, LAST)) })
}

/** İki işaretçi konumu arasındaki aralık. Hareketsiz tıklama bir saat oluşturur. */
export function drawnRange(day: Day, from: number, to: number): WorkingHours {
  const start = limit(Math.floor(Math.min(from, to) / STEP) * STEP, 0, LAST - STEP)
  const still = Math.abs(from - to) < STEP / 2
  const end = limit(still ? start + 60 : Math.ceil(Math.max(from, to) / STEP) * STEP, start + STEP, LAST)
  return { day, start: clockOf(start), end: clockOf(end) }
}

/** Yeni blok: boş günde olağan mesai, dolu günde ilk boş saat. */
export function freeRange(ranges: WorkingHours[], day: Day): WorkingHours | null {
  const own = ranges.filter(range => range.day === day)
  if (!own.length) return { day, start: '09:00', end: '17:00' }
  const free = (start: number) => own.every(range => minutes(range.end) <= start || minutes(range.start) >= start + 60)
  for (const from of [Math.max(...own.map(range => minutes(range.end))), 480, 0])
    for (let start = from; start + 60 <= LAST; start += STEP) if (free(start)) return { day, start: clockOf(start), end: clockOf(start + 60) }
  return null
}

export function overlapping(ranges: WorkingHours[]) {
  const found = new Set<number>()
  ranges.forEach((a, i) => ranges.forEach((b, j) => {
    if (i !== j && a.day === b.day && a.start < b.end && b.start < a.end) { found.add(i); found.add(j) }
  }))
  return found
}

/** Çakışan blok çiftleri; ileti saatleri tek tek yazar. */
export function overlapPairs(ranges: WorkingHours[]) {
  return ranges.flatMap((a, i) => ranges.slice(i + 1).filter(b => a.day === b.day && a.start < b.end && b.start < a.end)
    .map(b => a.start <= b.start ? [a, b] as const : [b, a] as const))
}
/** Çakışan blokları birleştirir. Yalnızca birbirine değen bloklar ayrı kalır. */
export function mergeOverlaps(ranges: WorkingHours[]) {
  return workingDays.flatMap(day => {
    const joined: WorkingHours[] = []
    for (const range of ranges.filter(item => item.day === day).sort((a, b) => a.start.localeCompare(b.start))) {
      const last = joined.at(-1)
      if (last && range.start < last.end) joined[joined.length - 1] = { ...last, end: last.end > range.end ? last.end : range.end }
      else joined.push(range)
    }
    return joined
  })
}
/** Bloktan bir saatlik ara çıkarır: uygunsa öğlen, değilse ortadan. */
export function addBreak(ranges: WorkingHours[], index: number) {
  const range = ranges[index]
  if (!range || lengthOf(range) < 90) return ranges
  const start = minutes(range.start), end = minutes(range.end)
  const from = start < 720 && end > 780 ? 720 : Math.floor((start + end - 60) / 2 / STEP) * STEP
  return [...ranges.slice(0, index), { ...range, end: clockOf(from) }, { ...range, start: clockOf(from + 60) }, ...ranges.slice(index + 1)]
}

const same = (a: WorkingHours, b: WorkingHours) => a.start === b.start && a.end === b.end
export const repeats = (ranges: WorkingHours[], range: WorkingHours, day: Day) => ranges.some(item => item.day === day && same(item, range))
/** Aynı saatleri başka bir günde açar veya kapatır. */
export const toggleRepeat = (ranges: WorkingHours[], range: WorkingHours, day: Day) => repeats(ranges, range, day)
  ? ranges.filter(item => item.day !== day || !same(item, range)) : [...ranges, { ...range, day }]

/** Pazartesi–Cuma saatlerini tek bir günün saatleriyle değiştirir. */
export const copyToWeekdays = (ranges: WorkingHours[], day: Day) => [
  ...ranges.filter(range => workingDays.indexOf(range.day) > 4 || range.day === day),
  ...workingDays.slice(0, 5).filter(target => target !== day).flatMap(target => ranges.filter(range => range.day === day).map(range => ({ ...range, day: target }))),
]
