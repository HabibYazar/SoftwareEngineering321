import { t } from '../../i18n/language'
import { useState, type CSSProperties } from 'react'
import { adjacentCalendarDate } from '../../components/dateOnly'
import { formatDateTime, formatDay, formatDuration, formatShortDay } from '../../components/time'
import { IconButton } from '../../components/ui'
import { hospitalInstant, shiftColors, shiftDuration, shiftLabels, shiftTypes, type Shift, type ShiftWindow } from './model'
import './shifts.css'

export type ShiftRow = Shift & { name: string }
const rosterDays = 14

// Her vardiya tek çubuktur; birden fazla güne yayılan nöbet bölünmeden çizilir.
export function DutyRoster({ rows, window, today, blocked, onEdit }: {
  rows: ShiftRow[]; window: ShiftWindow; today: string; blocked: boolean; onEdit: (shift: Shift) => void
}) {
  const [first, setFirst] = useState(() => today >= window.from && today <= window.to ? today : window.from)
  const dates = Array.from({ length: rosterDays }, (_, index) => adjacentCalendarDate(first, index)!)
  const start = Date.parse(hospitalInstant(first + 'T00:00')!)
  const end = Date.parse(hospitalInstant(adjacentCalendarDate(first, rosterDays)! + 'T00:00')!)
  const visible = rows.filter(row => Date.parse(row.endsAt) > start && Date.parse(row.startsAt) < end)
  const doctors = [...new Map(visible.map(row => [row.clinicianId, row.name]))].sort((a, b) => a[1].localeCompare(b[1], 'tr'))
  const percent = (value: number) => (100 * value / (end - start)).toFixed(3) + '%'
  function place(row: ShiftRow): CSSProperties {
    const from = Math.max(start, Date.parse(row.startsAt))
    const to = Math.min(end, Date.parse(row.endsAt))
    return { '--swatch': shiftColors[row.type], insetInlineStart: percent(from - start), inlineSize: percent(to - from) } as CSSProperties
  }
  return <div>
    <div className="table-toolbar">
      <IconButton icon="chevronLeft" label={t('Previous week')} disabled={first <= window.from} onClick={() => setFirst(adjacentCalendarDate(first, -7)!)} />
      <strong>{formatDay(dates[0])} – {formatDay(dates[rosterDays - 1])}</strong>
      <IconButton icon="chevronRight" label={t('Next week')} disabled={dates[rosterDays - 1] >= window.to} onClick={() => setFirst(adjacentCalendarDate(first, 7)!)} />
      <ul className="chart-legend">{shiftTypes.map(type => <li key={type}><span className="chart-swatch" style={{ '--swatch': shiftColors[type] } as CSSProperties} />{t(shiftLabels[type])}</li>)}</ul>
    </div>
    {doctors.length ? <div className="duty-roster" role="region" aria-label={t('Duty roster')} tabIndex={0}><table>
      <thead><tr><th scope="col" className="roster-doctor">{t('Doctor')}</th>{dates.map(date => <th key={date} scope="col" data-today={date === today || undefined}>{formatShortDay(date)}</th>)}</tr></thead>
      <tbody>{doctors.map(([id, name]) => <tr key={id}><th scope="row" title={name}>{name}</th><td colSpan={rosterDays}>
        <div className="roster-track" style={{ '--days': rosterDays } as CSSProperties}>{visible.filter(row => row.clinicianId === id).map(row => {
          const length = formatDuration(shiftDuration(row.startsAt, row.endsAt) * 60)
          const text = t(shiftLabels[row.type]) + ', ' + formatDateTime(row.startsAt) + ' – ' + formatDateTime(row.endsAt) + ' (' + length + ')'
          return <button key={row.id} type="button" className="roster-shift" disabled={blocked} title={text} aria-haspopup="dialog"
            aria-label={t('Edit shift: {0}, {1}', name, text)} style={place(row)} onClick={() => onEdit(row)}>{length}</button>
        })}</div></td></tr>)}</tbody></table></div> : <p className="table-empty">{t('No shifts in these two weeks.')}</p>}
  </div>
}
