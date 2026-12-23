import { live, t } from '../i18n/language'
import { useId, useLayoutEffect, useRef, useState, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react'
import { PageHeading } from '../components/PageHeading'
import { useFeedback } from '../components/FeedbackProvider'
import { Alert, Button } from '../components/ui'
import type { useResource } from '../components/useResource'
import { WorkflowError, workflowFieldMessage, workflowMessage } from './http'

// `screen` geniş ekranda tek ekrana sığan sayfadır.
export function WorkflowPage({ path, description, demo, actions, screen, children }: {
  path: string; description?: string; demo: boolean; actions?: ReactNode; screen?: boolean; children: ReactNode
}) {
  return <section className={(screen ? 'screen-page' : 'admin-page') + ' sprint-workflow'} aria-labelledby="page-title">
    <PageHeading path={path} description={description} actions={actions} />
    {demo && <Alert tone="warning">{t('Demo mode. Synthetic data is held in this tab and clears on reload.')}</Alert>}
    {children}
  </section>
}

export function Resource<T>({ resource, children, loading = t('Loading…'), retryDisabled }: {
  resource: ReturnType<typeof useResource<T>>; children: (data: T) => ReactNode; loading?: string; retryDisabled?: boolean
}) {
  const { state, retry } = resource
  if (state.status === 'loading') return <p className="resource-loading" role="status">{loading}</p>
  if (state.status === 'error') return <div className="admin-feedback">
    <Alert tone="error">{workflowMessage(state.error)}</Alert>
    <Button variant="secondary" disabled={retryDisabled} onClick={retry}>{t('Try again')}</Button>
  </div>
  return state.status === 'success' ? children(state.data) : null
}

export function SelectField({ label, error, children, ...props }: SelectHTMLAttributes<HTMLSelectElement> & { label: string; error?: string }) {
  const id = useId()
  return <div className="field"><label htmlFor={id}>{label}</label>
    <select {...props} className="text-field" id={id} aria-invalid={!!error || undefined}
      aria-describedby={error ? id + '-error' : undefined}>{children}</select>
    {error && <span className="field-error" id={id + '-error'}>{live(error)}</span>}
  </div>
}

export function TextArea({ label, error, hint, ...props }: TextareaHTMLAttributes<HTMLTextAreaElement> & {
  label: string; error?: string; hint?: string
}) {
  const id = useId()
  return <div className="field"><label htmlFor={id}>{label}</label>
    <textarea {...props} className="text-field" id={id} aria-invalid={!!error || undefined}
      aria-describedby={[hint && id + '-hint', error && id + '-error'].filter(Boolean).join(' ') || undefined} />
    {hint && <span className="field-hint" id={id + '-hint'}>{hint}</span>}
    {error && <span className="field-error" id={id + '-error'}>{live(error)}</span>}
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
