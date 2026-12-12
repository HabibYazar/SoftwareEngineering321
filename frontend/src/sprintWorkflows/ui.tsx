import { useEffect, useId, useRef, useState, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react'
import { Alert, Button } from '../components/ui'
import type { useResource } from '../components/useResource'
import { WorkflowError, workflowMessage } from './http'

export function WorkflowPage({ title, description, demo, children }: {
  title: string; description: string; demo: boolean; children: ReactNode
}) {
  return <section className="intro admin-page sprint-workflow" aria-labelledby="page-title">
    <div className="page-heading"><h1 id="page-title" tabIndex={-1}>{title}</h1><p className="muted">{description}</p></div>
    {demo && <Alert tone="warning">Demo mode. Synthetic data is held in this tab and clears on reload.</Alert>}
    {children}
  </section>
}

export function Resource<T>({ resource, children, loading = 'Loading…' }: {
  resource: ReturnType<typeof useResource<T>>; children: (data: T) => ReactNode; loading?: string
}) {
  const { state, retry } = resource
  if (state.status === 'loading') return <p className="resource-loading" role="status">{loading}</p>
  if (state.status === 'error') return <div className="admin-feedback">
    <Alert tone="error">{workflowMessage(state.error)}</Alert>
    <Button variant="secondary" onClick={retry}>Try again</Button>
  </div>
  return state.status === 'success' ? children(state.data) : null
}

export function SelectField({ label, error, children, ...props }: SelectHTMLAttributes<HTMLSelectElement> & { label: string; error?: string }) {
  const id = useId()
  return <div className="field"><label htmlFor={id}>{label}</label>
    <select {...props} className="text-field" id={id} aria-invalid={!!error || undefined}
      aria-describedby={error ? id + '-error' : undefined}>{children}</select>
    {error && <span className="field-error" id={id + '-error'}>{error}</span>}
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
    {error && <span className="field-error" id={id + '-error'}>{error}</span>}
  </div>
}

export function useAction() {
  const request = useRef<AbortController | null>(null)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<{ tone: 'info' | 'error'; text: string }>()
  const [error, setError] = useState<WorkflowError>()

  useEffect(() => () => { request.current?.abort() }, [])

  async function run<T>(operation: (signal: AbortSignal) => Promise<T>, success: (result: T) => string, onError?: (error: unknown) => void) {
    // React yeniden çizilmeden gelen ikinci tıklama da aynı isteği başlatamaz.
    if (request.current) return
    const controller = new AbortController()
    request.current = controller
    setBusy(true)
    clear()
    try {
      const result = await operation(controller.signal)
      if (!controller.signal.aborted) setNotice({ tone: 'info', text: success(result) })
    } catch (failure) {
      if (!controller.signal.aborted) {
        if (failure instanceof WorkflowError) setError(failure)
        setNotice({ tone: 'error', text: workflowMessage(failure) })
        onError?.(failure)
      }
    } finally {
      request.current = null
      if (!controller.signal.aborted) setBusy(false)
    }
  }

  function clear() {
    setNotice(undefined)
    setError(undefined)
  }

  const fieldError = (name: string) => error?.fields.some(field => field === name || field.startsWith(name + '[') || field.startsWith(name + '.'))
    ? 'The server rejected this field. Check its value.' : undefined

  return { busy, run, clear, fieldError, error, feedback: notice && <Alert tone={notice.tone}>{notice.text}</Alert> }
}
