import { t } from '../i18n/language'
import { useId, useRef, useState } from 'react'
import type { DateCalendar } from './DateCalendar'
import type { DateBounds } from './dateOnly'
import { Button, CloseButton } from './ui'
import './dateField.css'

// Takvim, tarih alanlarının ortak yardımcısıdır; yüklenemezse tarih klavyeyle girilmeye devam eder.
export function CalendarButton({ label, value, today, min, max, disabled, clearable, onCommit }: DateBounds & {
  label: string; value: string; today: string; disabled?: boolean; clearable: boolean; onCommit: (value: string) => void
}) {
  const dialogId = useId()
  const dialog = useRef<HTMLDialogElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  const [Calendar, setCalendar] = useState<typeof DateCalendar>()
  const [failed, setFailed] = useState(false)

  function openCalendar() {
    dialog.current?.showModal()
    setOpen(true)
    if (Calendar) return
    setFailed(false)
    void import('./DateCalendar').then(module => setCalendar(() => module.DateCalendar), () => setFailed(true))
  }

  function commit(next: string) {
    onCommit(next)
    dialog.current?.close()
  }

  return <>
    <button ref={trigger} className="button button--secondary hms-date-trigger" type="button"
      aria-label={t('Open calendar for {0}', label)} aria-haspopup="dialog" aria-expanded={open} aria-controls={dialogId}
      disabled={disabled || (!!min && !!max && min > max)} onClick={openCalendar}>
      <svg className="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden="true">
        <rect x="3" y="5" width="18" height="16" rx="2" /><path d="M3 10h18M8 3v4m8-4v4" />
      </svg>
    </button>
    <dialog id={dialogId} ref={dialog} className="hms-date-dialog" aria-labelledby={dialogId + '-heading'}
      onClose={() => { setOpen(false); trigger.current?.focus() }}>
      <div className="popup-heading">
        <h2 id={dialogId + '-heading'}>{label}</h2>
        <CloseButton label={t('Close calendar')} onClick={() => dialog.current?.close()} />
      </div>
      {open && <>
        {Calendar ? <Calendar value={value} today={today} min={min} max={max} select={commit} />
          : failed ? <p role="alert">{t('The calendar could not be loaded. Close this window and type the date.')}</p>
            : <p role="status">{t('Loading calendar…')}</p>}
        {clearable && <div className="hms-date-dialog-actions"><Button variant="tertiary" onClick={() => commit('')}>{t('Clear date')}</Button></div>}
      </>}
    </dialog>
  </>
}
