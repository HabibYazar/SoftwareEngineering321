import { useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { workingDays, workingHoursError, type WorkingHours } from '../../sprintWorkflows/model'
import { t } from '../../i18n'
import { shortDay } from './days'
import { addBreak, copyToWeekdays, drawnRange, freeRange, lengthOf, mergeOverlaps, minutes, moveRange, overlapPairs, overlapping, repeats, resizeRange, toggleRepeat } from './weekEdit'

type Drag = { mode: 'new' | 'move' | 'start' | 'end'; index: number; at: number; day: WorkingHours['day'] }
type Live = { ranges: WorkingHours[]; index: number }
export const hoursText = (total: number) => (total / 60).toLocaleString('en', { maximumFractionDigits: 2 }) + ' ' + t('h')
const sum = (ranges: WorkingHours[]) => ranges.reduce((total, range) => total + lengthOf(range), 0)

export function WeekGrid({ ranges, update, disabled }: { ranges: WorkingHours[]; update: (next: WorkingHours[]) => void; disabled: boolean }) {
  const [index, choose] = useState(-1)
  const [live, preview] = useState<Live>()
  const [past, setPast] = useState<WorkingHours[][]>([])
  const [whole, setWhole] = useState(false)
  const drag = useRef<Drag | undefined>(undefined)
  const grid = useRef<HTMLDivElement>(null)

  // The usual working day fills the grid. It grows when a saved range starts earlier or ends later.
  const from = whole ? 0 : Math.min(6, ...ranges.map(range => Math.floor(minutes(range.start) / 60)))
  const to = whole ? 24 : Math.max(22, ...ranges.map(range => Math.ceil(minutes(range.end) / 60)))
  const span = (to - from) * 60
  const shown = live?.ranges ?? ranges
  const selected = live?.index ?? index
  const current = shown[selected]
  const clashes = overlapping(shown)
  const problem = workingHoursError(ranges)
  const pairs = overlapPairs(shown)

  function apply(next: WorkingHours[], select = index) {
    setPast(items => [...items.slice(-29), ranges]); choose(select); update(next)
  }
  function undo() {
    const last = past.at(-1)
    if (last) { setPast(past.slice(0, -1)); choose(-1); update(last) }
  }
  function add(day: WorkingHours['day']) {
    const next = freeRange(ranges, day)
    if (next) apply([...ranges, next], ranges.length)
  }
  function remove() {
    apply(ranges.filter((_, i) => i !== index), -1)
  }

  function minuteAt(e: PointerEvent) {
    const box = grid.current!.querySelector('.week-lane')!.getBoundingClientRect()
    return from * 60 + (e.clientY - box.top) / box.height * span
  }
  function dayAt(e: PointerEvent) {
    const lanes = [...grid.current!.querySelectorAll('.week-lane')]
    const found = lanes.findIndex(lane => { const box = lane.getBoundingClientRect(); return e.clientX >= box.left && e.clientX < box.right })
    return workingDays[found]
  }
  function down(e: PointerEvent<HTMLDivElement>) {
    if (disabled || !e.isPrimary || e.button !== 0) return
    const target = e.target as HTMLElement
    const block = target.closest<HTMLElement>('.week-block'), day = dayAt(e)
    if (!day || (!block && !target.closest('.week-track'))) return
    const at = Number(block?.dataset.index ?? -1)
    const mode = block ? (target.dataset.edge as 'start' | 'end' | undefined) ?? 'move' : 'new'
    if (block) choose(at)
    drag.current = { mode, index: at, at: minuteAt(e), day }
    e.currentTarget.setPointerCapture(e.pointerId)
  }
  function result(e: PointerEvent, g: Drag): Live {
    const by = minuteAt(e) - g.at
    if (g.mode === 'new') return { ranges: [...ranges, drawnRange(g.day, g.at, g.at + by)], index: ranges.length }
    return { index: g.index, ranges: g.mode === 'move' ? moveRange(ranges, g.index, by, dayAt(e) ?? ranges[g.index].day) : resizeRange(ranges, g.index, g.mode, by) }
  }
  function move(e: PointerEvent<HTMLDivElement>) {
    const g = drag.current
    if (g) preview(result(e, g))
  }
  function up(e: PointerEvent<HTMLDivElement>) {
    const g = drag.current
    if (!g) return
    const next = result(e, g)
    stop()
    const old = ranges[g.index], now = next.ranges[next.index]
    if (g.mode === 'new' || old.day !== now.day || old.start !== now.start || old.end !== now.end) apply(next.ranges, next.index)
  }
  function stop() { drag.current = undefined; preview(undefined) }

  function keys(e: KeyboardEvent<HTMLElement>) {
    if (e.key === 'Escape') { stop(); return }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); undo(); return }
    const at = Number((e.target as HTMLElement).closest<HTMLElement>('.week-block')?.dataset.index ?? -1)
    if (!ranges[at]) return
    const range = ranges[at], day = workingDays.indexOf(range.day)
    const vertical = e.key === 'ArrowDown' ? 15 : e.key === 'ArrowUp' ? -15 : 0
    const sideways = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0
    if (e.key === 'Delete') { e.preventDefault(); apply(ranges.filter((_, i) => i !== at), -1); return }
    if (!vertical && !sideways) return
    e.preventDefault()
    if (vertical) apply(e.shiftKey ? resizeRange(ranges, at, 'end', vertical) : moveRange(ranges, at, vertical), at)
    else if (workingDays[day + sideways]) apply(moveRange(ranges, at, 0, workingDays[day + sideways]), at)
  }
  function change(fields: Partial<WorkingHours>) {
    apply(ranges.map((range, i) => i === index ? { ...range, ...fields } : range))
  }

  return <fieldset className="week-editor" disabled={disabled}>
    <div className="week-tools"><strong>{hoursText(sum(shown))} / {t('week')}</strong>
      <small>{t('Drag to draw, move or resize.')}</small>
      <button type="button" aria-pressed={whole} onClick={() => setWhole(!whole)}>{t('24 h')}</button>
      <button type="button" disabled={!past.length} onClick={undo}>{t('Undo')}</button></div>
    <div className="week-window">
      <div className="week-grid" ref={grid} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={stop} onKeyDown={keys}
        style={{ '--hours': to - from } as object}>
        <div className="week-axis" aria-hidden="true">{Array.from({ length: Math.floor((to - from) / 2) + 1 }, (_, i) =>
          <span key={i} style={{ top: i * 2 / (to - from) * 100 + '%' }}>{String(from + i * 2).padStart(2, '0')}</span>)}</div>
        {workingDays.map((day, d) => <div key={day} className="week-day" style={{ gridColumn: d + 2 }}>
          <button type="button" aria-label={t('Add time range for') + ' ' + t(day)} title={t('Add time range for') + ' ' + t(day)} onClick={() => add(day)}>
            <span>{shortDay(day)} +</span><small>{hoursText(sum(shown.filter(range => range.day === day)))}</small></button>
          <div className="week-lane">
            <div className="week-track" />
            {shown.map((range, i) => range.day === day && <button key={i} type="button" className="week-block" data-index={i}
              aria-pressed={i === selected} data-bad={clashes.has(i) || undefined} data-later={pairs.some(pair => pair[1] === range) || undefined} data-short={lengthOf(range) < 75 || undefined}
              aria-label={t(day) + ' ' + range.start + '–' + range.end + (clashes.has(i) ? ' · ' + t('Overlap') : '')}
              title={t(day) + ' ' + range.start + '–' + range.end + ' · ' + hoursText(lengthOf(range))} onClick={() => choose(i)}
              style={{ top: (minutes(range.start) - from * 60) / span * 100 + '%', height: Math.max(1.5, lengthOf(range) / span * 100) + '%' }}>
              <i data-edge="start" /><span>{range.start}<b>–</b>{range.end}{lengthOf(range) >= 180 && <small>{hoursText(lengthOf(range))}</small>}</span><i data-edge="end" /></button>)}
          </div>
        </div>)}
      </div>
    </div>
    {pairs.length > 0 ? <p role="alert" className="week-clash">{pairs.slice(0, 2).map(([a, b], i) => <span key={i}>
      <b>{t(a.day)}</b> {a.start}–{a.end} {t('overlaps')} {b.start}–{b.end}</span>)}{pairs.length > 2 && <span>+{pairs.length - 2}</span>}
      {!live && <button type="button" onClick={() => apply(mergeOverlaps(ranges), -1)}>{t('Merge blocks')}</button>}</p>
      : problem && <p role="alert">{t(problem)}</p>}
    <div className="time-inspector">{current && !live && index >= 0 ? <>
      <select aria-label={t('Weekday')} value={current.day} onChange={e => change({ day: workingDays[e.target.selectedIndex] })}>
        {workingDays.map(day => <option key={day} value={day}>{t(day)}</option>)}</select>
      <input aria-label={t('Start time')} type="time" step={900} value={current.start} onChange={e => change({ start: e.target.value })} />
      <input aria-label={t('End time')} type="time" step={900} value={current.end} onChange={e => change({ end: e.target.value })} />
      {lengthOf(current) >= 90 && <button type="button" onClick={() => apply(addBreak(ranges, index), index)}>{t('Add 1 h break')}</button>}
      <button type="button" onClick={() => apply(copyToWeekdays(ranges, current.day), -1)}>{t('Copy day to weekdays')}</button>
      <button type="button" className="danger" aria-label={t('Remove time range')} onClick={remove}>{t('Remove')}</button>
      <div className="week-repeat" role="group" aria-label={t('Same hours on')}><small>{t('Same hours on')}</small>
        {workingDays.map(day => <button type="button" key={day} aria-label={t(day)} aria-pressed={repeats(ranges, current, day)} disabled={day === current.day}
          onClick={() => apply(toggleRepeat(ranges, current, day), -1)}>{shortDay(day)}</button>)}</div></>
      : <small>{live && current ? t(current.day) + ' ' + current.start + '–' + current.end : t('Select a block to edit exact times or repeat it.')}</small>}</div>
  </fieldset>
}
