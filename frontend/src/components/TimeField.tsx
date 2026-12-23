import { live, lower, t } from '../i18n/language'
import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { DateField } from './DateField'
import { finishedTime, hourOptions, minuteOptions, stepTime, typedTime } from './timeOfDay'
import { Button, Icon } from './ui'
import './timeField.css'

const smooth = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'

// Tekerlek, dokunma, tıklama veya oklarla kaydırılan tek sütun. Ortadaki satır seçili değerdir.
function Wheel({ label, options, value, marked, autoFocus, onPick, onSide }: {
  label: string; options: string[]; value: string; marked: boolean; autoFocus?: boolean
  onPick: (value: string) => void; onSide: (by: 1 | -1) => void
}) {
  const id = useId()
  const list = useRef<HTMLDivElement>(null)
  const settle = useRef<number>(undefined)
  const placed = useRef(false)
  const gliding = useRef(false)
  const index = Math.max(0, options.indexOf(value))
  // Hızlı tekerlek adımları birbirini beklemez: hedef satır, ekran çizilmeden önce bilinir.
  const current = useRef(index)
  const pick = (next: number) => {
    current.current = Math.min(options.length - 1, Math.max(0, next))
    const option = options[current.current]
    if (option !== value || !marked) onPick(option)
  }
  const step = useRef(pick)
  useLayoutEffect(() => { step.current = pick })
  const row = () => (list.current!.firstElementChild as HTMLElement).offsetHeight

  useLayoutEffect(() => {
    const top = index * row()
    current.current = index
    gliding.current = placed.current && Math.abs(list.current!.scrollTop - top) > 1
    list.current!.scrollTo({ top, behavior: placed.current ? smooth() : 'auto' })
    placed.current = true
  }, [index, options.length])
  useEffect(() => { if (autoFocus) list.current!.focus({ preventScroll: true }) }, [autoFocus])
  useEffect(() => {
    const element = list.current!
    // Fare tekerleğinin her tıkı bir satırdır. Dokunmatik yüzeyin küçük adımları doğal kaydırmada kalır.
    const wheel = (event: WheelEvent) => {
      if (event.ctrlKey) return
      if (event.deltaMode === 0 && Math.abs(event.deltaY) < 40) { gliding.current = false; return }
      event.preventDefault()
      step.current(current.current + Math.sign(event.deltaY))
    }
    element.addEventListener('wheel', wheel, { passive: false })
    return () => { element.removeEventListener('wheel', wheel); window.clearTimeout(settle.current) }
  }, [])

  function scrolled() {
    window.clearTimeout(settle.current)
    settle.current = window.setTimeout(() => {
      // Seçimin kendi kaydırması yeni bir seçim sayılmaz.
      if (gliding.current) { gliding.current = false; return }
      const next = Math.round(list.current!.scrollTop / row())
      if (next !== current.current) step.current(next)
    }, 110)
  }
  function press(event: KeyboardEvent) {
    const next = ({ ArrowUp: index - 1, ArrowDown: index + 1, PageUp: index - 4, PageDown: index + 4, Home: 0, End: options.length - 1 } as Record<string, number>)[event.key]
    if (next !== undefined) { event.preventDefault(); pick(next) }
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') { event.preventDefault(); onSide(event.key === 'ArrowRight' ? 1 : -1) }
  }

  return <div className="time-wheel">
    <span id={id} aria-hidden="true">{label}</span>
    <div ref={list} className="time-wheel-list" role="listbox" tabIndex={0} aria-label={label} aria-activedescendant={id + '-' + options[index]}
      onScroll={scrolled} onTouchMove={() => { gliding.current = false }} onKeyDown={press}>
      {options.map((option, position) => <div key={option} id={id + '-' + option} role="option" aria-selected={marked && option === value}
        onClick={() => pick(position)}>{option}</div>)}
    </div>
  </div>
}

/** Saat alanı: elle yazılır veya açılan pencerede saat ve dakika sütunlarından seçilir. İkisi aynı değeri değiştirir. */
export function TimeField({ id, label, value, step = 15, required, disabled, readOnly, error, onValueChange, onDone }: {
  id?: string; label: string; value: string; step?: number; required?: boolean; disabled?: boolean; readOnly?: boolean; error?: string
  onValueChange: (value: string) => void
  /** Bir düzenleme bitti: alandan çıkıldı veya saat penceresi açıldı ya da kapandı. */
  onDone?: () => void
}) {
  const generated = useId()
  const fieldId = id ?? generated
  const control = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const popup = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  const [text, setText] = useState(value)
  const [seen, setSeen] = useState(value)
  const [base, setBase] = useState(value || '09:00')
  // Değer dışarıdan değişince (sürükleme, geri alma) metin onu izler; yarım yazılmış saat silinmez.
  if (value !== seen) {
    setSeen(value)
    if (value) setBase(value)
    if (typedTime(text) !== value) setText(value)
  }
  const [hour, minute] = (value || base).split(':')

  function change(next: string, shown = next) {
    setText(shown)
    if (next !== value) onValueChange(next)
  }
  // Boş alanda görünen saat ancak onaylanınca değer olur; pencereyi kapatmak alanı doldurmaz.
  function confirm() {
    change(hour + ':' + minute)
    popup.current?.hidePopover()
  }
  function finish() {
    const next = finishedTime(text)
    if (next) change(next)
    onDone?.()
  }

  // Pencere en üst katmandadır; kaydırılan alanlar ve iletişim kutuları onu kesmez.
  useLayoutEffect(() => {
    if (!open) return
    const place = () => {
      const anchor = control.current!.getBoundingClientRect()
      const box = popup.current!
      const gap = 6
      const below = anchor.bottom + gap + box.offsetHeight <= window.innerHeight - gap
      const top = below ? anchor.bottom + gap : anchor.top - gap - box.offsetHeight
      box.style.top = Math.max(gap, Math.min(top, window.innerHeight - box.offsetHeight - gap)) + 'px'
      box.style.left = Math.max(gap, Math.min(anchor.left, document.documentElement.clientWidth - box.offsetWidth - gap)) + 'px'
    }
    const scroll = (event: Event) => { if (!popup.current?.contains(event.target as Node)) place() }
    place()
    window.addEventListener('resize', place)
    window.addEventListener('scroll', scroll, true)
    return () => { window.removeEventListener('resize', place); window.removeEventListener('scroll', scroll, true) }
  }, [open])

  function typing(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'ArrowDown' && event.altKey) { event.preventDefault(); popup.current?.showPopover(); return }
    if (event.key === 'Enter') { finish(); return }
    if ((event.key !== 'ArrowUp' && event.key !== 'ArrowDown') || readOnly || !typedTime(text)) return
    event.preventDefault()
    const part = (event.currentTarget.selectionStart ?? 0) < 3 ? 'hour' : 'minute'
    change(stepTime(typedTime(text), part, event.key === 'ArrowUp' ? 1 : -1, step))
    requestAnimationFrame(() => input.current?.setSelectionRange(part === 'hour' ? 0 : 3, part === 'hour' ? 2 : 5))
  }
  function side(by: 1 | -1) {
    popup.current?.querySelectorAll<HTMLElement>('.time-wheel-list')[by > 0 ? 1 : 0].focus({ preventScroll: true })
  }

  return <div className="field time-field" onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) finish() }}>
    <label htmlFor={fieldId}>{label}</label>
    <div ref={control} className="time-field-control">
      <input ref={input} id={fieldId} className="text-field" type="text" inputMode="numeric" autoComplete="off" maxLength={5} placeholder={t('hh:mm')}
        value={text} required={required} disabled={disabled} readOnly={readOnly}
        aria-invalid={error ? true : undefined} aria-describedby={error ? fieldId + '-error' : undefined}
        onChange={event => change(typedTime(event.target.value), event.target.value)} onKeyDown={typing} />
      <button type="button" className="time-field-trigger" popoverTarget={fieldId + '-picker'} disabled={disabled || readOnly}
        aria-label={t('Choose {0}', lower(label))} aria-haspopup="dialog" aria-expanded={open}><Icon name="clock" /></button>
    </div>
    <div ref={popup} id={fieldId + '-picker'} className="time-picker" popover="auto" role="dialog" aria-label={t('Choose {0}', lower(label))}
      onToggle={event => { if (event.target === event.currentTarget) { setOpen(event.newState === 'open'); finish() } }}
      onKeyDown={event => {
        // Takvimdeki blok kısayolları bu pencerede çalışmaz; yalnızca Ctrl+Z geçer.
        if (!event.ctrlKey && !event.metaKey) event.stopPropagation()
        if (event.key === 'Enter' && (event.target as HTMLElement).role === 'listbox') { event.preventDefault(); confirm() }
      }}>
      {open && <>
        <div className="time-wheels">
          <Wheel label={t('Hour')} options={hourOptions} value={hour} marked={!!value} autoFocus onSide={side} onPick={next => change(next + ':' + minute)} />
          <Wheel label={t('Minute')} options={minuteOptions(step, minute)} value={minute} marked={!!value} onSide={side} onPick={next => change(hour + ':' + next)} />
        </div>
        <Button variant="secondary" onClick={confirm}>{t('Done')}</Button>
      </>}
    </div>
    {error && <span id={fieldId + '-error'} className="field-error">{live(error)}</span>}
  </div>
}

/** "YYYY-AA-GGTSS:DD" değerini tarih ve saat olarak düzenler. Eksik parça değeri eksik bırakır; ekranın kendi denetimi onu reddeder. */
export function DateTimeField({ label, value, today, step, required, disabled, onValueChange }: {
  label: string; value: string; today?: string; step?: number; required?: boolean; disabled?: boolean; onValueChange: (value: string) => void
}) {
  const [date, time = ''] = value.split('T')
  const join = (nextDate: string, nextTime: string) => nextDate || nextTime ? nextDate + 'T' + nextTime : ''
  return <div className="date-time-field" role="group" aria-label={label}>
    <DateField label={t('{0} date', label)} value={date} today={today} required={required} disabled={disabled} onValueChange={next => onValueChange(join(next, time))} />
    <TimeField label={t('{0} time', label)} value={time} step={step} required={required} disabled={disabled} onValueChange={next => onValueChange(join(date, next))} />
  </div>
}
