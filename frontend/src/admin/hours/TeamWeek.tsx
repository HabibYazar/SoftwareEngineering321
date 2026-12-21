import { useState, type KeyboardEvent } from 'react'
import { weeklyCoverage } from '../../analytics/operations'
import { t } from '../../i18n'
import { matchesName } from '../../staff/filtering'
import { workingDays, type WorkingHours } from '../../sprintWorkflows/model'
import { plainName } from './doctorName'
import { shortDay } from './days'
import { lengthOf, minutes } from './weekEdit'
import { hoursText } from './WeekGrid'

export type TeamMember = { id: string; name: string; department: string; ranges?: WorkingHours[] }
const FROM = 6, TO = 22, SPAN = (TO - FROM) * 60
const place = (value: string) => Math.min(100, Math.max(0, (minutes(value) - FROM * 60) / SPAN * 100))

/** Every doctor's week in one view. It is also the doctor switcher. */
export function TeamWeek({ team, selected, unsaved, disabled, onSelect }: {
  team: TeamMember[]; selected: string; unsaved: string[]; disabled: boolean; onSelect: (id: string) => void
}) {
  const [query, setQuery] = useState('')
  const [department, setDepartment] = useState('')
  const departments = [...new Set(team.map(row => row.department).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'tr'))
  const rows = team.filter(row => (!department || row.department === department) && matchesName(row.name, query))
  const coverage = weeklyCoverage(rows.map(row => ({ ranges: row.ranges ?? [] }))).map(day => day.slice(FROM, TO))
  const peak = Math.max(1, ...coverage.flat())
  function keys(e: KeyboardEvent<HTMLDivElement>) {
    const step = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0
    const at = rows.findIndex(row => row.id === selected)
    if (!step || disabled || !rows[at + step]) return
    e.preventDefault()
    onSelect(rows[at + step].id)
    e.currentTarget.querySelectorAll('button')[at + step].focus()
  }
  return <section className="doctor-switch team-week" aria-label={t('Team week')}>
    <div className="team-filter">
      <input type="search" aria-label={t('Find by name')} placeholder={t('Find by name')} value={query} onChange={e => setQuery(e.target.value)} />
      {departments.length > 1 && <select aria-label={t('Department')} value={department} onChange={e => setDepartment(e.target.value)}>
        <option value="">{t('All departments')}</option>{departments.map(name => <option key={name}>{name}</option>)}</select>}
    </div>
    <div className="team-head"><small>{rows.length} {t('doctors')}</small>
      {workingDays.map((day, d) => <div key={day}><span className="team-cover" aria-hidden="true">{coverage[d].map((value, i) =>
        <i key={i} title={t(day) + ' ' + String(FROM + i).padStart(2, '0') + ':00 · ' + value + ' ' + t('doctors')}><b style={{ height: value / peak * 100 + '%' }} /></i>)}</span>
        <small>{shortDay(day)}</small></div>)}</div>
    <div className="team-rows" onKeyDown={keys}>{rows.map(row => {
      const total = row.ranges?.reduce((all, range) => all + lengthOf(range), 0) ?? 0
      return <button type="button" key={row.id} disabled={disabled} aria-pressed={row.id === selected} onClick={() => onSelect(row.id)}
        title={row.name + (row.department ? ' · ' + row.department : '')}>
        <span><strong>{plainName(row.name)}{unsaved.includes(row.id) ? ' •' : ''}</strong>
          <small>{row.ranges ? total ? hoursText(total) : t('No hours') : '…'}</small></span>
        {workingDays.map(day => <span className="team-day" key={day}>{row.ranges?.filter(range => range.day === day).map((range, i) =>
          <i key={i} style={{ left: place(range.start) + '%', width: Math.max(4, place(range.end) - place(range.start)) + '%' }} />)}</span>)}
      </button>
    })}{!rows.length && <p role="status">{t('No matching doctors.')}</p>}</div>
  </section>
}
