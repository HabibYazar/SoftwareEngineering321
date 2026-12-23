import { t } from '../../i18n/language'
import type { CSSProperties } from 'react'
import { formatShortDay, formatTime } from '../../components/time'
import { dayParts, shiftColors, shiftLabels, type Shift } from './model'
import './shifts.css'

const hourMarks = [0, 6, 12, 18, 24]
const share = (minutes: number) => (minutes / 14.4).toFixed(3) + '%'

export interface ScheduleDay { date: string; weekday: string; bookable: { start: string; end: string }[] }
const minuteOf = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5))

// Haftanın yedi günü, 24 saatlik şeritler. Birden fazla güne yayılan vardiya her güne düşen parçasıyla çizilir, kaydı bölünmez.
export function WeekSchedule({ days, shifts, selected, today, onSelect }: {
  days: ScheduleDay[]; shifts: Shift[]; selected: string; today: string; onSelect: (date: string) => void
}) {
  return <div className="week-schedule">
    <div className="week-scale" aria-hidden="true"><span /><div>{hourMarks.map(hour => <span key={hour} style={{ insetInlineStart: share(hour * 60) }}>{String(hour).padStart(2, '0')}</span>)}</div></div>
    <ul>{days.map(({ date, weekday, bookable }) => {
      const parts = dayParts(shifts, date)
      const text = parts.map(part => t(shiftLabels[part.shift.type]) + ' ' + formatTime(part.shift.startsAt) + '–' + formatTime(part.shift.endsAt)).join(', ') || t('no shift')
      return <li key={date}><button type="button" aria-pressed={selected === date} data-today={date === today || undefined} onClick={() => onSelect(date)}
        aria-label={t(weekday) + ', ' + formatShortDay(date) + ': ' + text}>
        <span className="week-day"><strong>{t(weekday.slice(0, 3))}</strong> {formatShortDay(date)}</span>
        <span className="week-track">
          {bookable.map(range => <span key={range.start} className="week-bookable" style={{ insetInlineStart: share(minuteOf(range.start)), inlineSize: share(minuteOf(range.end) - minuteOf(range.start)) }} />)}
          {parts.map(part => <span key={part.shift.id} className="week-shift"
            style={{ '--swatch': shiftColors[part.shift.type], insetInlineStart: share(part.from), inlineSize: share(part.to - part.from) } as CSSProperties}>
            <span>{t(shiftLabels[part.shift.type])}</span></span>)}
        </span>
      </button></li>
    })}</ul>
  </div>
}
