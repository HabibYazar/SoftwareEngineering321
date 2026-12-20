import { isDateOnly } from '../../components/dateOnly.ts'

export const shiftLabels = { ON_CALL: 'On-call', DAY: 'Day', NIGHT: 'Night' } as const
export type ShiftType = keyof typeof shiftLabels
export interface Shift {
  id: string; clinicianId: string; type: ShiftType; startsAt: string; endsAt: string
  clinicianName?: string; note?: string; durationHours?: number; version?: number
}
export type ShiftInput = Pick<Shift, 'clinicianId' | 'type' | 'startsAt' | 'endsAt' | 'note' | 'durationHours' | 'version'>
export type ShiftWindow = { from: string; to: string }
export const maxShiftHours = 8784
export interface ShiftService {
  doctors(signal: AbortSignal): Promise<{ id: string; name: string }[]>
  list(signal: AbortSignal, window?: ShiftWindow): Promise<Shift[]>
  save(input: ShiftInput, signal: AbortSignal, id?: string): Promise<void>
  remove(id: string, signal: AbortSignal): Promise<void>
}

const hospitalClock = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Europe/Istanbul', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
})

export function hospitalLocalTime(timestamp: string) {
  return hospitalClock.format(new Date(timestamp)).replace(' ', 'T')
}

function timestamp(local: string) {
  if (!/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):(?:00|15|30|45)$/.test(local) || !isDateOnly(local.slice(0, 10))) return
  const guessed = Date.parse(local + 'Z')
  const localAtGuess = Date.parse(hospitalLocalTime(new Date(guessed).toISOString()) + 'Z')
  const corrected = new Date(guessed - (localAtGuess - guessed)).toISOString()
  return hospitalLocalTime(corrected) === local ? corrected : undefined
}

export function shiftDuration(startsAt: string, endsAt: string) {
  return (Date.parse(endsAt) - Date.parse(startsAt)) / 3_600_000
}

export function shiftOverlaps(input: ShiftInput, shifts: Shift[], id?: string) {
  return shifts.some(shift => shift.id !== id && shift.clinicianId === input.clinicianId
    && Date.parse(shift.startsAt) < Date.parse(input.endsAt) && Date.parse(input.startsAt) < Date.parse(shift.endsAt))
}

export function validateShift(draft: { clinicianId: string; type: ShiftType; start: string; end: string; duration: string;
  endMode: 'date' | 'duration'; note?: string; version?: number }, shifts: Shift[], id?: string): { input: ShiftInput } | { error: string } {
  const startsAt = timestamp(draft.start)
  if (!draft.clinicianId || !Object.hasOwn(shiftLabels, draft.type) || !startsAt) {
    return { error: 'Choose a physician, a shift type and a start on a quarter hour.' }
  }
  let endsAt = timestamp(draft.end)
  let durationHours: number | undefined
  if (draft.endMode === 'duration') {
    const duration = Number(draft.duration)
    const end = new Date(Date.parse(startsAt) + duration * 3_600_000)
    if (!(duration > 0) || duration > maxShiftHours || !Number.isInteger(duration * 4) || !Number.isFinite(end.getTime())
      || end.getUTCFullYear() > 9999) return { error: 'Enter a positive duration in quarter-hour increments, up to 8784 hours.' }
    endsAt = end.toISOString()
    durationHours = duration
  }
  if (!endsAt || Date.parse(endsAt) <= Date.parse(startsAt)) return { error: 'The shift end must be after the start and on a quarter hour.' }
  if (shiftDuration(startsAt, endsAt) > maxShiftHours) return { error: 'A shift can be at most 8784 hours long.' }
  const note = draft.note?.trim() || undefined
  if (note && note.length > 500) return { error: 'Use 500 characters or fewer for the note.' }
  const input = { clinicianId: draft.clinicianId, type: draft.type, startsAt, endsAt, durationHours, note, version: draft.version }
  return shiftOverlaps(input, shifts, id) ? { error: 'This shift overlaps another shift for the same physician.' } : { input }
}
