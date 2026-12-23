import { t } from '../i18n/language'
import { useId, useLayoutEffect, useRef, type ReactNode } from 'react'
import { CloseButton } from './ui'
import './dialog.css'

// Yerel dialog odağı içeride tutar ve Escape ile kapanır; kapanınca odak açan düğmeye döner.
export function Dialog({ title, description, className = '', onClose, children }: {
  title: string; description?: ReactNode; className?: string; onClose: () => void; children: ReactNode
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const id = useId()
  useLayoutEffect(() => {
    const element = dialog.current!
    const trigger = document.activeElement
    element.showModal()
    return () => {
      element.close()
      if (trigger instanceof HTMLElement && trigger.isConnected && !trigger.matches(':disabled')) trigger.focus()
    }
  }, [])
  return <dialog ref={dialog} className={'app-dialog ' + className} aria-labelledby={id} aria-describedby={description ? id + '-description' : undefined}
    onCancel={event => { event.preventDefault(); onClose() }}
    onPointerDown={event => {
      // Yalnızca pencerenin dışına basınca kapanır; iç boşluğa basmak kapatmaz.
      const area = event.currentTarget.getBoundingClientRect()
      if (event.target === event.currentTarget && (event.clientX < area.left || event.clientX > area.right
        || event.clientY < area.top || event.clientY > area.bottom)) onClose()
    }}>
    <div className="popup-heading">
      <div><h2 id={id}>{title}</h2>{description && <p id={id + '-description'} className="muted">{description}</p>}</div>
      <CloseButton label={t('Close')} onClick={onClose} />
    </div>
    {children}
  </dialog>
}
