import { useEffect, useId, useRef, type ReactNode } from 'react'
import { t } from '../i18n'
import { CloseButton } from './ui'

/** A native modal that is open while it is mounted. Confirmation dialogs open above it. */
export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const id = useId()
  useEffect(() => {
    const element = dialog.current!
    const trigger = document.activeElement
    element.showModal()
    element.querySelector<HTMLElement>('form :is(input,select,textarea):not(:disabled)')?.focus()
    return () => {
      element.close()
      if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus()
    }
  }, [])
  return <dialog className="workspace-dialog edit-dialog" ref={dialog} aria-labelledby={id} onCancel={event => {
    // A cancel event from a nested control such as a file or date picker must not close the form.
    if (event.target !== event.currentTarget) return
    event.preventDefault(); onClose()
  }}>
    <div className="popup-heading"><h2 id={id}>{title}</h2><CloseButton label={t('Close')} onClick={onClose} /></div>
    {children}
  </dialog>
}
