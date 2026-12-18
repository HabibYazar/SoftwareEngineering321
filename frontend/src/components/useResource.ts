import { useEffect, useState } from 'react'
import { startResourceRequest, type ResourceResult } from './resourceRequest.ts'

// Yükleyici veya yenileme değiştiğinde eski veri ilk çizimde gizlenir.
export function useResource<T>(load: ((signal: AbortSignal) => Promise<T>) | null, refreshVersion = 0) {
  const [attempt, setAttempt] = useState(0)
  const [settled, setSettled] = useState<{
    load: typeof load; refreshVersion: number; attempt: number; result: ResourceResult<T>
    lastSuccess?: { status: 'success'; data: T; timestamp: number }
  } | null>(null)

  useEffect(() => {
    if (!load) return
    return startResourceRequest(load, result => {
      const timestamp = Date.now()
      setSettled(previous => ({
        load, refreshVersion, attempt, result,
        lastSuccess: result.status === 'success' ? { ...result, timestamp }
          : previous?.load === load ? previous.lastSuccess : undefined,
      }))
    })
  }, [load, refreshVersion, attempt])

  const state = !load ? { status: 'unavailable' as const }
    : settled?.load === load && settled.refreshVersion === refreshVersion && settled.attempt === attempt
      ? settled.result : { status: 'loading' as const }
  return { state, attempt, lastSuccess: settled?.load === load ? settled?.lastSuccess : undefined,
    retry: () => setAttempt(previous => previous + 1) }
}
