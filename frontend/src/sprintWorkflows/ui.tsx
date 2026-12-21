import { t } from '../i18n'
import { useId, useLayoutEffect, useRef, useState, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react'
import { useFeedback } from '../components/FeedbackProvider'
import { Alert, Button } from '../components/ui'
import type { useResource } from '../components/useResource'
import { WorkflowError, workflowFieldMessage, workflowMessage } from './http'

export function WorkflowPage({ title, description, demo, children }: {
  title: string; description?: string; demo: boolean; children: ReactNode
}) {
  return <section className="intro admin-page sprint-workflow" aria-labelledby="page-title">
    <div className="page-heading"><h1 id="page-title" tabIndex={-1}>{t(title)}</h1>{description && <p className="muted">{t(description)}</p>}</div>
    {demo && <Alert tone="warning">{t("Demo mode. Synthetic data is held in this tab and clears on reload.")}</Alert>}
    {children}
  </section>
}

export function Resource<T>({ resource, children, loading = 'Loading…', retryDisabled }: {
  resource: ReturnType<typeof useResource<T>>; children: (data: T) => ReactNode; loading?: string; retryDisabled?: boolean
}) {
  const { state, retry } = resource
  if (state.status === 'loading') return <p className="resource-loading" role="status">{t(loading)}</p>
  if (state.status === 'error') return <div className="admin-feedback">
    <Alert tone="error">{workflowMessage(state.error)}</Alert>
    <Button variant="secondary" disabled={retryDisabled} onClick={retry}>{t("Try again")}</Button>
  </div>
  return state.status === 'success' ? children(state.data) : null
}

export function SelectField({ label, error, children, ...props }: SelectHTMLAttributes<HTMLSelectElement> & { label: string; error?: string }) {
  const id = useId()
  return <div className="field"><label htmlFor={id}>{t(label)}</label>
    <select {...props} className="text-field" id={id} aria-invalid={!!error || undefined}
      aria-describedby={error ? id + '-error' : undefined}>{children}</select>
    {error && <span className="field-error" id={id + '-error'}>{t(error)}</span>}
  </div>
}

export function TextArea({ label, error, hint, ...props }: TextareaHTMLAttributes<HTMLTextAreaElement> & {
  label: string; error?: string; hint?: string
}) {
  const id = useId()
  return <div className="field"><label htmlFor={id}>{t(label)}</label>
    <textarea {...props} className="text-field" id={id} aria-invalid={!!error || undefined}
      aria-describedby={[hint && id + '-hint', error && id + '-error'].filter(Boolean).join(' ') || undefined} />
    {hint && <span className="field-hint" id={id + '-hint'}>{t(hint)}</span>}
    {error && <span className="field-error" id={id + '-error'}>{t(error)}</span>}
  </div>
}

export function useAction(messageForFailure = workflowMessage) {
  const feedback = useFeedback()
  const request = useRef<AbortController | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<WorkflowError>()

  useLayoutEffect(() => () => { request.current?.abort() }, [])

  async function run<T>(operation: (signal: AbortSignal) => Promise<T>, success: (result: T) => string, onError?: (error: unknown) => boolean | void) {
    // React yeniden çizilmeden gelen ikinci tıklama da aynı isteği başlatamaz.
    if (request.current || !feedback.isCurrent()) return false
    const controller = new AbortController()
    request.current = controller
    setBusy(true)
    clear()
    const announce = feedback.begin()
    try {
      const result = await operation(controller.signal)
      if (controller.signal.aborted || !feedback.isCurrent()) return false
      const message = success(result)
      if (message) announce('success', message)
      return true
    } catch (failure) {
      if (!controller.signal.aborted && feedback.isCurrent()) {
        if (failure instanceof WorkflowError) setError(failure)
        if (!onError?.(failure)) announce('error', messageForFailure(failure))
      }
      return false
    } finally {
      request.current = null
      if (!controller.signal.aborted && feedback.isCurrent()) setBusy(false)
    }
  }

  function clear() {
    feedback.clear()
    setError(undefined)
  }

  const fieldError = (name: string) => workflowFieldMessage(error, name)

  return { busy, pending: () => request.current !== null, run, clear, fieldError, error }
}
