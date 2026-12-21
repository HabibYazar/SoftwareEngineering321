import { useLanguage } from '../i18n'
import { t } from '../i18n'
import { createContext, useCallback, useContext, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { useAuth } from '../auth/AuthProvider'
import { createConfirmationRequest, type Confirmation, type ConfirmationRequest } from './confirmation'
import { Button, CloseButton } from './ui'
import './feedback.css'

type Tone = 'success' | 'warning' | 'error'
const titles: Record<Tone, string> = { success: 'Success', warning: 'Warning', error: 'Error' }
type Notice = { owner: object; tone: Tone; message: string }
export type Announce = (tone: Tone, message: string) => void
const FeedbackContext = createContext<{
  request: (request: ConfirmationRequest) => void
  cancel: (owner?: object) => void
  begin: (owner: object) => Announce
  clear: (owner?: object) => void
  isCurrent: () => boolean
} | null>(null)

export function FeedbackProvider({ children }: { children: ReactNode }) {
  useLanguage()
  const { sessionMarker, isSessionCurrent } = useAuth()
  const current = useRef<ConfirmationRequest | null>(null)
  const [confirmation, setConfirmation] = useState<ConfirmationRequest | null>(null)
  const [notice, setNotice] = useState<Notice | null>(null)
  const noticeVersion = useRef(0)

  const request = useCallback((next: ConfirmationRequest) => {
    if (current.current) return
    current.current = next
    setConfirmation(next)
  }, [])
  const cancel = useCallback((owner?: object) => {
    const pending = current.current
    if (!pending || (owner && pending.owner !== owner)) return
    current.current = null
    setConfirmation(null)
    pending.finish(false)
  }, [])
  const clear = useCallback((owner?: object) => {
    if (!owner) noticeVersion.current++
    setNotice(existing => !owner || owner === existing?.owner ? null : existing)
  }, [])
  const notify = useCallback((next: Notice) => {
    setNotice(existing => existing?.owner === next.owner && existing.message === next.message
      && existing.tone === next.tone ? existing : next)
  }, [])
  const begin = useCallback((owner: object): Announce => {
    const version = ++noticeVersion.current
    setNotice(null)
    return (tone, message) => {
      if (noticeVersion.current === version) notify({ owner, tone, message })
    }
  }, [notify])

  useLayoutEffect(() => { cancel(); clear() }, [sessionMarker, cancel, clear])

  function finish(pending: ConfirmationRequest, confirmed: boolean) {
    if (current.current !== pending) return
    current.current = null
    setConfirmation(null)
    pending.finish(confirmed)
  }

  return <FeedbackContext.Provider value={{ request, cancel, clear, begin, isCurrent: isSessionCurrent }}>
    {children}
    <aside className="app-notifications" aria-label={t("Operation notifications")}>
      <div role="status" aria-atomic="true">{notice && notice.tone !== 'error' && <Notification notice={notice} onDismiss={() => clear()} />}</div>
      <div role="alert" aria-atomic="true">{notice?.tone === 'error' && <Notification notice={notice} onDismiss={() => clear()} />}</div>
    </aside>
    {confirmation && <ConfirmationDialog options={confirmation.confirmation}
      onAnswer={confirmed => finish(confirmation, confirmed)} />}
  </FeedbackContext.Provider>
}

function Notification({ notice, onDismiss }: { notice: Notice; onDismiss: () => void }) {
  return <div className={'app-notice app-notice--' + notice.tone}>
    <div><strong>{t(titles[notice.tone])}</strong><p>{t(notice.message)}</p></div>
    <CloseButton label={t("Dismiss notification")} onClick={onDismiss} />
  </div>
}

function ConfirmationDialog({ options, onAnswer }: { options: Confirmation; onAnswer: (confirmed: boolean) => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const cancel = useRef<HTMLButtonElement>(null)
  const id = useId()
  useLayoutEffect(() => {
    const element = dialog.current!
    const trigger = document.activeElement
    element.showModal()
    cancel.current?.focus()
    return () => {
      element.close()
      if (trigger instanceof HTMLElement && trigger.isConnected && !trigger.matches(':disabled')) trigger.focus()
      else document.getElementById('main-content')?.focus()
    }
  }, [])
  return <dialog ref={dialog} className="app-confirmation" aria-labelledby={id} aria-describedby={id + '-description'}
    onCancel={event => { event.preventDefault(); onAnswer(false) }}>
    <div className="popup-heading">
      <h2 id={id}>{t(options.title)}</h2>
      <CloseButton label={t("Close confirmation")} onClick={() => onAnswer(false)} />
    </div>
    <p id={id + '-description'}>{t(options.description)}</p>
    <div className="app-confirmation-actions">
      <button ref={cancel} type="button" className="button button--secondary" onClick={() => onAnswer(false)}>{t("Cancel")}</button>
      <Button variant={options.danger ? 'danger' : 'primary'} onClick={() => onAnswer(true)}>{t(options.action)}</Button>
    </div>
  </dialog>
}

export function useFeedback() {
  const context = useContext(FeedbackContext)
  const owner = useRef({})
  const active = useRef(true)
  const cancel = context?.cancel
  useLayoutEffect(() => {
    active.current = true
    const key = owner.current
    return () => { active.current = false; cancel?.(key) }
  }, [cancel])
  const isCurrent = () => active.current && (context?.isCurrent() ?? true)

  return {
    isCurrent,
    confirm(options: Confirmation, accept: () => void) {
      if (isCurrent()) context?.request(createConfirmationRequest(options, owner.current, isCurrent, accept))
    },
    notify(tone: Tone, message: string) {
      if (isCurrent()) context?.begin(owner.current)(tone, message)
    },
    begin(): Announce {
      const announce = context?.begin(owner.current)
      return (tone, message) => { if (isCurrent()) announce?.(tone, message) }
    },
    clear: () => context?.clear(owner.current),
    cancelConfirmation: cancel,
    clearNotice: context?.clear,
  }
}
