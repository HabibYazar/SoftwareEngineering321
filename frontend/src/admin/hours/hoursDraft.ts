import { locale, t } from '../../i18n/language.ts'
import { workingDays, workingHoursError, type WorkingHours } from '../../sprintWorkflows/model.ts'
import { lengthOf } from './weekEdit.ts'

// Haftalık saatlerin tek taslağı. Gün kartları, saat alanları, takvim ve önizleme aynı kaydı okur; sunucuya yalnızca Kaydet yazar.
export type HoursSource = 'manual' | 'calendar'
type Day = WorkingHours['day']
interface HoursStep { before: WorkingHours[]; source: HoursSource; key?: string }
export interface HoursDraft { saved: WorkingHours[]; ranges: WorkingHours[]; steps: HoursStep[] }

const text = (range: WorkingHours) => range.start + '–' + range.end
export const hoursOn = (ranges: WorkingHours[], day: Day) => ranges.filter(range => range.day === day)
  .sort((a, b) => a.start.localeCompare(b.start) || a.end.localeCompare(b.end))
export const dayText = (ranges: WorkingHours[], day: Day) => hoursOn(ranges, day).map(text).join(', ') || t('No hours')
export const changedDays = (a: WorkingHours[], b: WorkingHours[]) => workingDays.filter(day => dayText(a, day) !== dayText(b, day))
export const totalMinutes = (ranges: WorkingHours[]) => ranges.reduce((total, range) => total + lengthOf(range), 0)
export const hoursText = (minutes: number) => t('{0} h', (minutes / 60).toLocaleString(locale(), { maximumFractionDigits: 2 }))

export const startDraft = (saved: WorkingHours[]): HoursDraft => ({ saved, ranges: saved, steps: [] })
export const discardDraft = (draft: HoursDraft) => startDraft(draft.saved)
export const isChanged = (draft: HoursDraft) => changedDays(draft.saved, draft.ranges).length > 0

/** Tamamlanan bir işlem bir geri alma adımıdır. Aynı anahtarla süren düzenleme (yazılan bir saat gibi) aynı adımda kalır. */
export function editDraft(draft: HoursDraft, ranges: WorkingHours[], source: HoursSource, key?: string): HoursDraft {
  if (!changedDays(draft.ranges, ranges).length) return draft
  const last = draft.steps.at(-1)
  if (key && last?.key === key && last.source === source) return { ...draft, ranges }
  return { ...draft, ranges, steps: [...draft.steps, { before: draft.ranges, source, key }] }
}

/** Alandan çıkınca adım kapanır; sonraki değişiklik ayrı geri alınır. */
export function closeStep(draft: HoursDraft): HoursDraft {
  const last = draft.steps.at(-1)
  return last?.key ? { ...draft, steps: [...draft.steps.slice(0, -1), { ...last, key: undefined }] } : draft
}

export function undoDraft(draft: HoursDraft): HoursDraft {
  const last = draft.steps.at(-1)
  return last ? { ...draft, ranges: last.before, steps: draft.steps.slice(0, -1) } : draft
}

/**
 * Başka bir yönetici arada kaydettiyse (#192): taslakta değişmiş günler korunur, diğer günler son kayıttan gelir.
 * Tek geri alma adımı kalır ve son kayda döner.
 */
export function rebaseDraft(draft: HoursDraft, latest: WorkingHours[]): HoursDraft {
  const own = new Set(changedDays(draft.saved, draft.ranges))
  const ranges = workingDays.flatMap(day => hoursOn(own.has(day) ? draft.ranges : latest, day))
  return editDraft(startDraft(latest), ranges, 'calendar')
}

/** Takvimde değiştirilmiş ve kayıtlı saatlerden hâlâ farklı olan günler. */
export function calendarDays(draft: HoursDraft): Day[] {
  const touched = new Set(draft.steps.flatMap((step, index) => step.source === 'calendar'
    ? changedDays(step.before, draft.steps[index + 1]?.before ?? draft.ranges) : []))
  return changedDays(draft.saved, draft.ranges).filter(day => touched.has(day))
}

export function changeSummary(draft: HoursDraft) {
  const calendar = calendarDays(draft)
  return changedDays(draft.saved, draft.ranges).map(day => ({ day, before: dayText(draft.saved, day), after: dayText(draft.ranges, day),
    calendar: calendar.includes(day) }))
}

/** Yazılmakta olan, henüz geçerli olmayan saatler. Taslağa ve takvime geçmez; anahtar aralığın sırasıdır. */
export type PendingTimes = Record<number, { start: string; end: string }>

export function timeProblem({ start, end }: { start: string; end: string }): { field: 'start' | 'end'; message: string } | null {
  for (const [field, value] of [['start', start], ['end', end]] as const) {
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) return { field, message: 'Enter a complete time.' }
    if (Number(value.slice(3)) % 15) return { field, message: 'Use quarter hours, such as 09:15.' }
  }
  return start < end ? null : { field: 'end', message: 'The end must be after the start.' }
}

/** Kaydı engelleyen ilk sorun; boş metin taslağın kaydedilebileceğini belirtir. */
export function draftProblem(ranges: WorkingHours[], pending: PendingTimes) {
  const open = Object.keys(pending).map(Number).find(index => ranges[index])
  return open === undefined ? workingHoursError(ranges) : t('Finish the time you are entering on {0}.', t(ranges[open].day))
}
