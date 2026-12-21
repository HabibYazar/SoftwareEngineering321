import { workingDays, type WorkingHours } from '../../sprintWorkflows/model.ts'

type Day = WorkingHours['day']
/** The API stores HH:mm on quarter hours, so 23:45 is the latest end. */
export const LAST = 1425
export const STEP = 15
export const minutes = (value: string) => Number(value.slice(0, 2)) * 60 + Number(value.slice(3)) || 0
export const clockOf = (value: number) => String(Math.floor(value / 60)).padStart(2, '0') + ':' + String(value % 60).padStart(2, '0')
export const lengthOf = (range: WorkingHours) => Math.max(0, minutes(range.end) - minutes(range.start))
const limit = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))
const quarter = (value: number) => Math.round(value / STEP) * STEP
const replace = (ranges: WorkingHours[], index: number, next: WorkingHours) => ranges.map((range, i) => i === index ? next : range)

/** Move a block by time and optionally to another day. Its length never changes. */
export function moveRange(ranges: WorkingHours[], index: number, by: number, day: Day = ranges[index].day) {
  const range = ranges[index], length = lengthOf(range)
  const start = limit(quarter(minutes(range.start) + by), 0, LAST - length)
  return replace(ranges, index, { day, start: clockOf(start), end: clockOf(start + length) })
}

/** Drag one edge. The block always keeps at least one slot. */
export function resizeRange(ranges: WorkingHours[], index: number, edge: 'start' | 'end', by: number) {
  const range = ranges[index], start = minutes(range.start), end = minutes(range.end)
  return replace(ranges, index, edge === 'start'
    ? { ...range, start: clockOf(limit(quarter(start + by), 0, end - STEP)) }
    : { ...range, end: clockOf(limit(quarter(end + by), start + STEP, LAST)) })
}

/** The range between two pointer positions. A click without movement creates one hour. */
export function drawnRange(day: Day, from: number, to: number): WorkingHours {
  const start = limit(Math.floor(Math.min(from, to) / STEP) * STEP, 0, LAST - STEP)
  const still = Math.abs(from - to) < STEP / 2
  const end = limit(still ? start + 60 : Math.ceil(Math.max(from, to) / STEP) * STEP, start + STEP, LAST)
  return { day, start: clockOf(start), end: clockOf(end) }
}

/** A sensible new block: a working day when the day is empty, otherwise the first free hour. */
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

/** Pairs of blocks that clash, so the message can name the exact times. */
export function overlapPairs(ranges: WorkingHours[]) {
  return ranges.flatMap((a, i) => ranges.slice(i + 1).filter(b => a.day === b.day && a.start < b.end && b.start < a.end)
    .map(b => a.start <= b.start ? [a, b] as const : [b, a] as const))
}
/** Join clashing blocks into one. Blocks that only touch stay separate. */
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
/** Cut a one-hour break out of a block: at noon when possible, otherwise in the middle. */
export function addBreak(ranges: WorkingHours[], index: number) {
  const range = ranges[index]
  if (!range || lengthOf(range) < 90) return ranges
  const start = minutes(range.start), end = minutes(range.end)
  const from = start < 720 && end > 780 ? 720 : Math.floor((start + end - 60) / 2 / STEP) * STEP
  return [...ranges.slice(0, index), { ...range, end: clockOf(from) }, { ...range, start: clockOf(from + 60) }, ...ranges.slice(index + 1)]
}

const same = (a: WorkingHours, b: WorkingHours) => a.start === b.start && a.end === b.end
export const repeats = (ranges: WorkingHours[], range: WorkingHours, day: Day) => ranges.some(item => item.day === day && same(item, range))
/** Turn the same hours on or off for another day. */
export const toggleRepeat = (ranges: WorkingHours[], range: WorkingHours, day: Day) => repeats(ranges, range, day)
  ? ranges.filter(item => item.day !== day || !same(item, range)) : [...ranges, { ...range, day }]

/** Replace Monday to Friday with the hours of one day. */
export const copyToWeekdays = (ranges: WorkingHours[], day: Day) => [
  ...ranges.filter(range => workingDays.indexOf(range.day) > 4 || range.day === day),
  ...workingDays.slice(0, 5).filter(target => target !== day).flatMap(target => ranges.filter(range => range.day === day).map(range => ({ ...range, day: target }))),
]
