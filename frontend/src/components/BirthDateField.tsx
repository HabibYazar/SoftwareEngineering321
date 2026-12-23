import { live, t } from '../i18n/language'
import { useId, useState, type ClipboardEvent, type FocusEvent, type KeyboardEvent } from 'react'
import { CalendarButton } from './CalendarButton'
import { localDateValue, type DateBounds } from './dateOnly'
import { emptyParts, joinDate, lastDayIfInvalid, monthNames, parseDateText, splitDate, type DateParts } from './dateParts'
import './dateField.css'

// Gün, ay ve yıl ayrı ayrı girilir; geçmiş bir yıla ulaşmak için ay ay gezmek gerekmez. Takvim de yıl ve ay seçtirir.
export function BirthDateField({ id, name, label, value, min, max, today = localDateValue(), required, disabled, error, onValueChange, onBlur }: DateBounds & {
  id?: string; name?: string; label: string; value: string; today?: string; required?: boolean; disabled?: boolean; error?: string
  onValueChange: (value: string) => void; onBlur?: () => void
}) {
  const generatedId = useId()
  const fieldId = id ?? generatedId
  const [draft, setDraft] = useState<DateParts>(() => splitDate(value))
  // Değer dışarıdan değiştiyse (takvim, form sıfırlama) parçalar değerden okunur; yarım giriş korunur.
  const parts = joinDate(draft) === value ? draft : value ? splitDate(value) : emptyParts
  const last = lastDayIfInvalid(parts)
  const month = t(monthNames[Number(parts.month) - 1])
  const message = last ? t('{0} has {1} days.', t(month) + (parts.year.length === 4 ? ' ' + parts.year : ''), last) : error
  const invalid = message ? true : undefined
  const describedBy = fieldId + '-hint' + (message ? ' ' + fieldId + '-error' : '')
  const maxYear = Number((max ?? '9999').slice(0, 4))
  const minYear = Number((min ?? '0001').slice(0, 4))

  function change(next: Partial<DateParts>) {
    const joined = { ...parts, ...next }
    setDraft(joined)
    onValueChange(joinDate(joined))
  }

  function paste(event: ClipboardEvent) {
    const pasted = parseDateText(event.clipboardData.getData('text'))
    if (!pasted) return
    event.preventDefault()
    setDraft(splitDate(pasted))
    onValueChange(pasted)
  }

  // Yukarı ve aşağı oklar günü ve yılı sınırlar içinde birer birer değiştirir.
  function step(event: KeyboardEvent, part: 'day' | 'year') {
    const direction = event.key === 'ArrowUp' ? 1 : event.key === 'ArrowDown' ? -1 : 0
    if (!direction) return
    event.preventDefault()
    const [low, high, start] = part === 'day' ? [1, 31, direction > 0 ? 1 : 31] : [minYear, maxYear, maxYear]
    change({ [part]: String(parts[part] ? Math.max(low, Math.min(high, Number(parts[part]) + direction)) : start) })
  }

  function blur(event: FocusEvent<HTMLFieldSetElement>) {
    if (!event.currentTarget.contains(event.relatedTarget)) onBlur?.()
  }

  const shared = { disabled, required, 'aria-invalid': invalid, 'aria-describedby': describedBy }
  return <fieldset className="field birth-date-field" onBlur={blur}>
    <legend>{label}</legend>
    <input type="hidden" name={name} value={value} disabled={disabled} />
    <div className="birth-date-control">
      <input {...shared} id={fieldId} className="text-field" type="text" inputMode="numeric" maxLength={2} placeholder={t('Day|calendar')} aria-label={t('Day|calendar')} autoComplete="off"
        value={parts.day} onPaste={paste} onKeyDown={event => step(event, 'day')} onChange={event => change({ day: event.target.value.replace(/\D/g, '').slice(0, 2) })} />
      <select {...shared} className="text-field" aria-label={t('Month')} value={parts.month} onChange={event => change({ month: event.target.value })}>
        <option value="">{t('Month')}</option>
        {monthNames.map((label, index) => <option key={label} value={index + 1}
          disabled={!!max && Number(parts.year) === maxYear && index + 1 > Number(max.slice(5, 7))}>{t(label)}</option>)}
      </select>
      <input {...shared} className="text-field" type="text" inputMode="numeric" maxLength={4} placeholder={t('Year')} aria-label={t('Year')} autoComplete="off"
        value={parts.year} onPaste={paste} onKeyDown={event => step(event, 'year')} onChange={event => change({ year: event.target.value.replace(/\D/g, '').slice(0, 4) })} />
      <CalendarButton label={label} value={value} today={today} min={min} max={max} disabled={disabled} clearable={!!value}
        onCommit={next => { setDraft(splitDate(next)); onValueChange(next); onBlur?.() }} />
    </div>
    <span id={fieldId + '-hint'} className="field-hint">{t('Type the date, paste it, or use the calendar.')}</span>
    {message && <span id={fieldId + '-error'} className="field-error">{live(message)}</span>}
  </fieldset>
}
