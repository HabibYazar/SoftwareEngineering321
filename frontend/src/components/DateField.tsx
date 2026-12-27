import { language, live, t } from '../i18n/language'
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import { CalendarButton } from './CalendarButton'
import { adjacentCalendarDate, formatDateOnly, isWithinDateBounds, localDateValue, type DateBounds } from './dateOnly'
import { dateText, typedDate } from './dateParts'

interface DateFieldProps extends DateBounds {
  id?: string
  name?: string
  label: string
  value: string
  today?: string
  required?: boolean
  disabled?: boolean
  error?: string
  onValueChange: (value: string) => void
  onBlur?: () => void
}

/** Tarih alanı. Tarayıcının yerel tarih kutusu kendi dilini izlediği için metin seçili dilde yazılır; değer YYYY-AA-GG kalır. */
export function DateField({ id, name, label, value, min, max, today = localDateValue(), required,
  disabled, error, onValueChange, onBlur }: DateFieldProps) {
  const generatedId = useId()
  const fieldId = id ?? generatedId
  const input = useRef<HTMLInputElement>(null)
  const [text, setText] = useState(() => dateText(value))
  const [seen, setSeen] = useState(value)
  const [shownIn, setShownIn] = useState(language())
  const [left, setLeft] = useState(false)
  // Değer dışarıdan (takvim, form sıfırlama) veya dil değişince metin onu izler; yarım yazılmış tarih silinmez.
  if (value !== seen || language() !== shownIn) {
    const own = value === seen && !typedDate(text)
    setSeen(value)
    setShownIn(language())
    if (!own) setText(dateText(value))
  }

  const unreadable = text.trim() !== '' && !typedDate(text)
  const message = error ? live(error) : left && unreadable ? t('Enter a valid date.') : undefined
  // Yerel tarih kutusunun form kısıtları: okunamayan veya sınır dışındaki tarih formu göndermez.
  const constraint = unreadable ? t('Enter a valid date.')
    : value && min && value < min ? t('Choose a date on or after {0}.', formatDateOnly(min))
    : value && max && value > max ? t('Choose a date on or before {0}.', formatDateOnly(max)) : ''
  useEffect(() => { input.current!.setCustomValidity(constraint) }, [constraint])

  function change(next: string, shown: string) {
    setText(shown)
    setSeen(next)
    if (next !== value) onValueChange(next)
  }

  function commit(next: string) {
    change(next, dateText(next))
    onBlur?.()
  }

  function finish() {
    const typed = typedDate(text)
    if (typed) setText(dateText(typed))
    setLeft(true)
    onBlur?.()
  }

  // Yukarı ve aşağı oklar sınırlar içinde bir gün ilerler veya geri gider.
  function step(event: KeyboardEvent) {
    const direction = event.key === 'ArrowUp' ? 1 : event.key === 'ArrowDown' ? -1 : 0
    if (!direction || unreadable) return
    event.preventDefault()
    const next = value ? adjacentCalendarDate(value, direction) : today
    if (next && isWithinDateBounds(next, { min, max })) change(next, dateText(next))
  }

  return <div className="field hms-date-field">
    <label htmlFor={fieldId}>{label}</label>
    <div className="hms-date-field-control">
      <input ref={input} id={fieldId} name={name} className="text-field hms-date-input" type="text" inputMode="numeric" autoComplete="off"
        placeholder={t('dd/mm/yyyy')} value={text} required={required} disabled={disabled}
        aria-invalid={message ? true : undefined} aria-describedby={message ? fieldId + '-error' : undefined}
        onFocus={() => setLeft(false)} onBlur={finish} onKeyDown={step} onChange={event => change(typedDate(event.target.value), event.target.value)} />
      <CalendarButton label={label} value={value} today={today} min={min} max={max} disabled={disabled}
        clearable={!required && !!value} onCommit={commit} />
    </div>
    {message && <span id={fieldId + '-error'} className="field-error">{message}</span>}
  </div>
}
