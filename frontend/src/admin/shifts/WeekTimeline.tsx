import { t } from '../../i18n/language'
import type { CSSProperties } from 'react'
import { formatDateTime, formatDuration, formatShortDay } from '../../components/time'
import type { ShiftRow } from './DutyRoster'
import { shiftColors, shiftDuration, shiftLabels, shiftTypes, type Shift } from './model'
import { partTimes, timelineParts, weekDates } from './shiftWeek'
import '../../components/charts/charts.css'
import './shiftWeek.css'

const weekdays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

// Bütün hekimlerin bir haftalık nöbetleri. Haftalık çalışma saatleri burada gösterilmez.
export function WeekTimeline({ rows, monday, today, departments, blocked, onEdit }: {
  rows: ShiftRow[]; monday: string; today: string; departments: ReadonlyMap<string, string>; blocked: boolean; onEdit: (shift: Shift) => void
}) {
  const dates = weekDates(monday)
  const parts = timelineParts(rows, monday)
  const doctors = [...new Map(parts.map(({ shift }) => [shift.clinicianId, shift.name]))].sort((a, b) => a[1].localeCompare(b[1], 'tr'))
  if (!doctors.length) return <p className="table-empty" role="status">{t('No shifts in this week.')}</p>
  return <>
    <ul className="chart-legend week-timeline-legend" aria-label={t('Shift types')}>{shiftTypes.map(type => <li key={type}>
      <span className="chart-swatch" style={{ '--swatch': shiftColors[type] } as CSSProperties} />{t(shiftLabels[type])}</li>)}</ul>
    <div className="week-timeline" role="region" aria-label={t('Weekly shift timeline')} tabIndex={0}><table>
      <thead><tr><th scope="col" className="week-timeline-doctor">{t('Doctor')}</th>{dates.map((date, index) =>
        <th key={date} scope="col" data-today={date === today || undefined} aria-current={date === today ? 'date' : undefined}>
          {t(weekdays[index])} <span>{formatShortDay(date)}</span></th>)}</tr></thead>
      <tbody>{doctors.map(([id, name]) => <tr key={id}>
        <th scope="row" className="week-timeline-doctor"><span>{name}</span><small>{departments.get(id) ?? t('Department not available')}</small></th>
        <td colSpan={7}><div className="week-timeline-track">{parts.filter(({ shift }) => shift.clinicianId === id).map(part => {
          const { shift } = part
          const text = t(shiftLabels[shift.type]) + ', ' + formatDateTime(shift.startsAt) + ' – ' + formatDateTime(shift.endsAt)
            + ' (' + formatDuration(shiftDuration(shift.startsAt, shift.endsAt) * 60) + ')'
          return <button key={shift.id} type="button" className="week-timeline-shift" data-type={shift.type} disabled={blocked} aria-haspopup="dialog" title={text}
            aria-label={t('Edit shift: {0}, {1}', name, text)} data-before={part.startsBefore || undefined} data-after={part.endsAfter || undefined}
            style={{ '--swatch': shiftColors[shift.type], insetInlineStart: part.offset.toFixed(3) + '%', inlineSize: part.size.toFixed(3) + '%' } as CSSProperties}
            onClick={() => onEdit(shift)}><strong>{t(shiftLabels[shift.type])}</strong><span>{partTimes(part)}</span></button>
        })}</div></td></tr>)}</tbody></table></div>
  </>
}
