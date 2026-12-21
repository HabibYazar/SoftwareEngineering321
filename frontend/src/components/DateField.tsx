import { language, toggleLanguage } from '../i18n'
import { t } from '../i18n'
import { useId, useRef, useState } from 'react'
import type { DateCalendar } from './DateCalendar'
import { localDateValue, type DateBounds } from './dateOnly'
import { Button, CloseButton } from './ui'
import './dateField.css'

interface DateFieldProps extends DateBounds {
  id?: string
  name?: string
  label: string
  value: string
  unavailableDates?: readonly string[]
  today?: string
  required?: boolean
  disabled?: boolean
  error?: string
  onValueChange: (value: string) => void
  onBlur?: () => void
}

export function DateField({ id, name, label, value, min, max, today = localDateValue(), required,
  disabled, unavailableDates, error, onValueChange, onBlur }: DateFieldProps) {
  const generatedId = useId()
  const fieldId = id ?? generatedId
  const dialogId = generatedId + '-calendar'
  const input = useRef<HTMLInputElement>(null)
  const dialog = useRef<HTMLDialogElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  const [Calendar, setCalendar] = useState<typeof DateCalendar>()
  const [failed, setFailed] = useState(false)
  const unavailable = !!min && !!max && min > max

  function openCalendar() {
    dialog.current?.showModal()
    setOpen(true)
    if (Calendar) return
    // Takvim ilk açılışta yüklenir. Yükleme başarısız olsa da tarih alanı klavyeyle düzenlenebilir.
    setFailed(false)
    void import('./DateCalendar').then(module => setCalendar(() => module.DateCalendar), () => setFailed(true))
  }

  function commit(next: string) {
    if (!next && input.current) input.current.value = ''
    onValueChange(next)
    onBlur?.()
    dialog.current?.close()
  }

  return <div className="field hms-date-field">
    <label htmlFor={fieldId}>{t(label)}</label>
    <div className="hms-date-field-control">
      {/* Yerel giriş klavyeyle düzenlemeyi ve form kısıtlarını korur. Takvimi ayrı düğme açar. */}
      <input ref={input} id={fieldId} name={name} className="text-field hms-date-input" type="date" lang={language} value={value}
        min={min} max={max} required={required} disabled={disabled}
        aria-invalid={error ? true : undefined} aria-describedby={error ? fieldId + '-error' : undefined}
        onBlur={onBlur} onChange={event => { if (!unavailableDates?.includes(event.currentTarget.value)) onValueChange(event.currentTarget.value) }} />
      <button ref={trigger} className="button button--secondary hms-date-trigger" type="button"
        aria-label={t('Open calendar for') + ' ' + t(label)} aria-haspopup="dialog" aria-expanded={open} aria-controls={dialogId}
        disabled={disabled || unavailable} onClick={openCalendar}>
        <svg className="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden="true">
          <rect x="3" y="5" width="18" height="16" rx="2" /><path d="M3 10h18M8 3v4m8-4v4" />
        </svg>
      </button>
    </div>
    {error && <span id={fieldId + '-error'} className="field-error">{t(error)}</span>}
    {!!unavailableDates?.length && <small>{t('Verified unavailable dates are disabled. Refresh to recheck.')}</small>}
    <dialog id={dialogId} ref={dialog} className="hms-date-dialog" aria-labelledby={dialogId + '-heading'}
      onClose={() => { setOpen(false); trigger.current?.focus() }}>
      <div className="popup-heading">
        <h2 id={dialogId + '-heading'}>{t(label)}</h2>
        <button type="button" className="button button--secondary" aria-label={language==='tr'?'English':'Türkçe'} onClick={toggleLanguage}>{language==='tr'?'EN':'TR'}</button>
        <CloseButton lang={language} label={t("Close calendar")} onClick={() => dialog.current?.close()} />
      </div>
      {open && <>
        {Calendar ? <Calendar locale={language} unavailableDates={unavailableDates} value={value} today={today} min={min} max={max} select={commit} />
          : failed ? <p role="alert" lang={language}>{t("Calendar unavailable. Close and type the date.")}</p>
            : <p role="status" lang={language}>{t("Loading calendar…")}</p>}
        {!required && (value || input.current?.validity.badInput) && <div className="hms-date-dialog-actions" lang={language}>
          <Button variant="tertiary" onClick={() => commit('')}>{t("Clear date")}</Button>
        </div>}
      </>}
    </dialog>
  </div>
}
