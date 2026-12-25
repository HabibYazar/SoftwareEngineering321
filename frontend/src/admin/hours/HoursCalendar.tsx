import { t } from '../../i18n/language'
import { useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { Button, Icon } from '../../components/ui'
import { workingDays, type WorkingHours } from '../../sprintWorkflows/model'
import { SelectField } from '../../sprintWorkflows/ui'
import { changedDays, hoursText, totalMinutes } from './hoursDraft'
import { addBreak, copyToWeekdays, drawnRange, freeRange, lengthOf, mergeOverlaps, minutes, moveRange, overlapPairs, overlapping, repeats, resizeRange, STEP, toggleRepeat } from './weekEdit'

type Day = WorkingHours['day']
type Drag = { mode: 'new' | 'move' | 'start' | 'end'; index: number; at: number; day: Day; pointer: number }
/** Bitmemiş sürükleme. Bütün görünümler bunu çizer; bırakılana kadar taslağa girmez. */
export type LiveHours = { ranges: WorkingHours[]; index: number }

const shortDay = (day: Day) => t(day.slice(0, 3))

export function HoursCalendar({ ranges, live, onLive, onCommit, onUndo, canUndo, disabled, timeFields, actions }: {
  ranges: WorkingHours[]; live?: LiveHours; onLive: (live?: LiveHours) => void
  /** key: basılı tutulan ok tuşu tek geri alma adımı olur. */
  onCommit: (next: WorkingHours[], key?: string) => void
  onUndo: () => void; canUndo: boolean; disabled: boolean
  timeFields: (index: number) => ReactNode; actions: ReactNode
}) {
  const [picked, choose] = useState(-1)
  const [count, setCount] = useState(ranges.length)
  // Bloklar başka bir yerden silinince veya eklenince sıra kayar; seçim yanlış bloğa geçmez.
  if (count !== ranges.length) { setCount(ranges.length); choose(-1) }
  const [whole, setWhole] = useState(false)
  const drag = useRef<Drag | undefined>(undefined)
  const grid = useRef<HTMLDivElement>(null)
  const focusNext = useRef<number | null>(null)

  // Olağan çalışma günü alanı doldurur; daha erken veya geç bir aralık varsa alan genişler.
  // Ölçek bırakılana kadar sabittir, yoksa sürüklenen blok imlecin altından kayar.
  const from = whole ? 0 : Math.min(6, ...ranges.map(range => Math.floor(minutes(range.start) / 60)))
  const to = whole ? 24 : Math.max(22, ...ranges.map(range => Math.ceil(minutes(range.end) / 60)))
  const span = (to - from) * 60
  const shown = live?.ranges ?? ranges
  const selected = live?.index ?? picked
  const current: WorkingHours | undefined = shown[selected]
  const clashes = overlapping(shown)
  const pairs = overlapPairs(shown)

  useLayoutEffect(() => {
    const index = focusNext.current
    if (index === null) return
    focusNext.current = null
    const block = grid.current?.querySelector<HTMLElement>(`[data-index="${index}"]`)
    ;(block ?? grid.current)?.focus({ preventScroll: true })
  }, [ranges])

  function apply(next: WorkingHours[], select: number, key?: string) {
    choose(select)
    if (!changedDays(ranges, next).length) return
    setCount(next.length); focusNext.current = select; onCommit(next, key)
  }
  function undo() {
    if (!canUndo || disabled) return
    choose(-1); focusNext.current = -1; onUndo()
  }
  function stop() { drag.current = undefined; delete grid.current?.dataset.dragging; onLive(undefined) }

  const laneBox = () => grid.current!.querySelector('.hours-lane')!.getBoundingClientRect()
  /**
   * Sürüklerken değişen gün paneli, kartlar veya düzenleme alanı takvimi kaydırabilir. Sayfa aynı ölçüde kaydırılır;
   * kaydırılamayan kısım başlangıç noktasından düşülür. Böylece saati yalnızca imleç ve kullanıcının kaydırması değiştirir.
   */
  function steady(event: PointerEvent, change: () => void) {
    const { top } = laneBox(), at = minuteAt(event)
    flushSync(change)
    window.scrollBy({ top: laneBox().top - top, behavior: 'instant' })
    if (drag.current) drag.current.at += minuteAt(event) - at
  }
  function minuteAt(event: PointerEvent) {
    const box = laneBox()
    return from * 60 + (event.clientY - box.top) / box.height * span
  }
  function dayAt(event: PointerEvent): Day | undefined {
    return workingDays[[...grid.current!.querySelectorAll('.hours-lane')].findIndex(lane => {
      const box = lane.getBoundingClientRect()
      return event.clientX >= box.left && event.clientX < box.right
    })]
  }
  function down(event: PointerEvent<HTMLDivElement>) {
    if (disabled || drag.current || !event.isPrimary || event.button !== 0) return
    const target = event.target as HTMLElement
    const block = target.closest<HTMLElement>('.hours-block')
    const day = dayAt(event)
    if (!day || (!block && !target.closest('.hours-track'))) return
    const index = Number(block?.dataset.index ?? -1)
    if (!block) { event.preventDefault(); grid.current!.focus({ preventScroll: true }) }
    drag.current = { mode: block ? (target.dataset.edge as 'start' | 'end' | undefined) ?? 'move' : 'new', index, at: minuteAt(event), day, pointer: event.pointerId }
    grid.current!.dataset.dragging = ''
    event.currentTarget.setPointerCapture(event.pointerId)
    if (block) steady(event, () => choose(index))
  }
  function result(event: PointerEvent, active: Drag): LiveHours {
    const by = minuteAt(event) - active.at
    if (active.mode === 'new') return { ranges: [...ranges, drawnRange(active.day, active.at, active.at + by)], index: ranges.length }
    return { index: active.index, ranges: active.mode === 'move' ? moveRange(ranges, active.index, by, dayAt(event) ?? ranges[active.index].day)
      : resizeRange(ranges, active.index, active.mode, by) }
  }
  function move(event: PointerEvent<HTMLDivElement>) {
    const active = drag.current
    if (active?.pointer === event.pointerId) steady(event, () => onLive(result(event, active)))
  }
  function up(event: PointerEvent<HTMLDivElement>) {
    const active = drag.current
    if (active?.pointer !== event.pointerId) return
    const next = result(event, active)
    stop()
    apply(next.ranges, next.index)
  }

  function keys(event: KeyboardEvent<HTMLElement>) {
    // Metin alanlarında tarayıcının kendi geri alması çalışır.
    if ((event.target as HTMLElement).matches('input, select')) return
    if (event.key === 'Escape' && drag.current) { event.preventDefault(); stop(); return }
    if ((event.ctrlKey || event.metaKey) && !event.shiftKey && event.key.toLowerCase() === 'z') { event.preventDefault(); if (!drag.current) undo(); return }
    const index = Number((event.target as HTMLElement).closest<HTMLElement>('.hours-block')?.dataset.index ?? -1)
    const range = ranges[index]
    if (!range || drag.current || disabled || event.ctrlKey || event.metaKey || event.altKey) return
    if (event.key === 'Delete') { event.preventDefault(); apply(ranges.filter((_, position) => position !== index), -1); return }
    const vertical = event.key === 'ArrowDown' ? STEP : event.key === 'ArrowUp' ? -STEP : 0
    const sideways = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0
    if (!vertical && !sideways) return
    event.preventDefault()
    if (vertical) apply(event.shiftKey ? resizeRange(ranges, index, 'end', vertical) : moveRange(ranges, index, vertical), index, heldKey(event))
    else {
      const day = workingDays[workingDays.indexOf(range.day) + sideways]
      if (day) apply(moveRange(ranges, index, 0, day), index, heldKey(event))
    }
  }
  const presses = useRef(0)
  function heldKey(event: KeyboardEvent) {
    if (!event.repeat) presses.current++
    return 'key-' + presses.current
  }

  return <fieldset className="hours-grid-editor" disabled={disabled} onKeyDown={keys}>
    <legend className="sr-only">{t('Interactive weekly hours')}</legend>
    <div className="hours-grid-tools">
      <strong>{t('{0} per week', hoursText(totalMinutes(shown)))}</strong>
      <span className="hours-grid-hint">{t('Drag to draw, move or resize.')}</span>
      <Button variant="secondary" className="button--compact" aria-pressed={whole} onClick={() => setWhole(!whole)}>{t('{0} h', 24)}</Button>
      <Button variant="secondary" className="button--compact" disabled={!canUndo} title={t('Undo the last change (Ctrl+Z)')} onClick={undo}><Icon name="undo" /> {t('Undo')}</Button>
    </div>
    <div className="hours-grid-window">
      <div className="hours-grid" ref={grid} tabIndex={-1} role="group" aria-label={t('Weekly hours grid')} aria-describedby="hours-grid-keys" style={{ '--hours': to - from } as CSSProperties}
        onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={stop} onLostPointerCapture={() => { if (drag.current) stop() }}>
        <div className="hours-axis" aria-hidden="true">{Array.from({ length: Math.floor((to - from) / 2) + 1 }, (_, index) =>
          <span key={index} style={{ top: index * 2 / (to - from) * 100 + '%' }}>{String(from + index * 2).padStart(2, '0')}:00</span>)}</div>
        {workingDays.map((day, column) => <div key={day} className="hours-column" style={{ gridColumn: column + 2 }}>
          <button type="button" className="hours-column-heading" aria-label={t('Add time range on {0}', t(day))} title={t('Add time range on {0}', t(day))} onClick={() => {
            const next = freeRange(ranges, day)
            if (next) apply([...ranges, next], ranges.length)
          }}><span>{shortDay(day)} <Icon name="plus" /></span><small>{hoursText(totalMinutes(shown.filter(range => range.day === day)))}</small></button>
          <div className="hours-lane">
            <div className="hours-track" />
            {shown.map((range, index) => range.day === day && <button key={index} type="button" className="hours-block" data-index={index}
              aria-pressed={index === selected} data-overlap={clashes.has(index) || undefined} data-later={pairs.some(pair => pair[1] === range) || undefined}
              data-short={lengthOf(range) < 120 || undefined} onClick={() => choose(index)}
              aria-label={(clashes.has(index) ? t('{0} {1}–{2}, {3}, overlaps', t(day), range.start, range.end, hoursText(lengthOf(range))) : t(day) + ' ' + range.start + '–' + range.end + ', ' + hoursText(lengthOf(range)))}
              style={{ top: (minutes(range.start) - from * 60) / span * 100 + '%', height: lengthOf(range) / span * 100 + '%' }}>
              <i data-edge="start" /><span>{range.start}–{range.end} <small>{hoursText(lengthOf(range))}</small></span><i data-edge="end" /></button>)}
          </div>
        </div>)}
      </div>
    </div>
    {pairs.length > 0 && <div role="alert" className="hours-overlap">
      {pairs.slice(0, 2).map(([a, b], index) => <span key={index}><strong>{t(a.day)}</strong> {t('{0}–{1} overlaps {2}–{3}', a.start, a.end, b.start, b.end)}</span>)}
      {pairs.length > 2 && <span>{t('and {0} more', pairs.length - 2)}</span>}
      {!live && <Button variant="secondary" className="button--compact" onClick={() => apply(mergeOverlaps(ranges), -1)}>{t('Merge blocks')}</Button>}
    </div>}
    <div className="hours-inspector" data-selected={current ? true : undefined}>{current && !live ? <>
      <SelectField label={t('Day|calendar')} value={current.day} onChange={event =>
        onCommit(ranges.map((range, index) => index === picked ? { ...range, day: event.target.value as Day } : range))}>
        {workingDays.map(day => <option key={day} value={day}>{t(day)}</option>)}</SelectField>
      {timeFields(picked)}
      <div className="hours-inspector-actions">
        {lengthOf(current) >= 90 && <Button variant="secondary" className="button--compact" onClick={() => apply(addBreak(ranges, picked), picked)}>{t('Add 1 h break')}</Button>}
        <Button variant="secondary" className="button--compact" onClick={() => apply(copyToWeekdays(ranges, current.day), -1)}>{t('Copy day to weekdays')}</Button>
        <Button variant="danger" className="button--compact" onClick={() => apply(ranges.filter((_, index) => index !== picked), -1)}>{t('Remove')}</Button>
      </div>
      <div className="hours-repeat" role="group" aria-label={t('Same hours on')}><span className="muted">{t('Same hours on')}</span>
        {workingDays.map(day => <button type="button" key={day} aria-label={t(day)} aria-pressed={repeats(ranges, current, day)} disabled={disabled || day === current.day}
          onClick={() => apply(toggleRepeat(ranges, current, day), -1)}>{shortDay(day)}</button>)}</div>
    </> : <p className="muted">{live && current ? `${t(current.day)} ${current.start}–${current.end}, ${hoursText(lengthOf(current))}` : t('Select a block to set exact times or repeat it.')}</p>}</div>
    <p id="hours-grid-keys" className="hours-grid-hint">{t('Keyboard: arrows move the selected block, Shift with up or down changes its end, Delete removes it, Ctrl+Z undoes the last change.')}</p>
    {actions}
  </fieldset>
}
