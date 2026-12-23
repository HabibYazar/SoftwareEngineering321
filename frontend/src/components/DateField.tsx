import { live, locale } from '../i18n/language'
import { useId, useRef } from 'react'
import { CalendarButton } from './CalendarButton'
import { localDateValue, type DateBounds } from './dateOnly'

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

export function DateField({ id, name, label, value, min, max, today = localDateValue(), required,
  disabled, error, onValueChange, onBlur }: DateFieldProps) {
  const generatedId = useId()
  const fieldId = id ?? generatedId
  const input = useRef<HTMLInputElement>(null)

  function commit(next: string) {
    if (!next && input.current) input.current.value = ''
    onValueChange(next)
    onBlur?.()
  }

  return <div className="field hms-date-field">
    <label htmlFor={fieldId}>{label}</label>
    <div className="hms-date-field-control">
      {/* Yerel giriş klavyeyle düzenlemeyi ve form kısıtlarını korur. Takvimi ayrı düğme açar. */}
      <input ref={input} id={fieldId} name={name} className="text-field hms-date-input" type="date" lang={locale()} value={value}
        min={min} max={max} required={required} disabled={disabled}
        aria-invalid={error ? true : undefined} aria-describedby={error ? fieldId + '-error' : undefined}
        onBlur={onBlur} onChange={event => onValueChange(event.currentTarget.value)} />
      <CalendarButton label={label} value={value} today={today} min={min} max={max} disabled={disabled}
        clearable={!required && !!value} onCommit={commit} />
    </div>
    {error && <span id={fieldId + '-error'} className="field-error">{live(error)}</span>}
  </div>
}
