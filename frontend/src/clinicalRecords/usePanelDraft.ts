import { useLayoutEffect, useMemo, useRef, useState } from 'react'

export type PanelDraft = (dirty: boolean, saving: boolean) => void
const panels = ['history', 'medications', 'reports'] as const
export type ClinicalPanel = typeof panels[number]

export function useClinicalDrafts() {
  const [draft, setDraft] = useState({ dirty: false, saving: false })
  const edits = useRef<Partial<Record<ClinicalPanel, typeof draft>>>({})
  const report = useMemo(() => Object.fromEntries(panels.map(panel => [panel, (dirty: boolean, saving: boolean) => {
    edits.current[panel] = { dirty, saving }
    const values = Object.values(edits.current)
    const next = { dirty: values.some(item => item.dirty), saving: values.some(item => item.saving) }
    setDraft(previous => previous.dirty === next.dirty && previous.saving === next.saving ? previous : next)
  }])) as Record<ClinicalPanel, PanelDraft>, [])
  return { ...draft, report }
}

export function usePanelDraft(report: PanelDraft | undefined, dirty: boolean, saving: boolean) {
  useLayoutEffect(() => {
    report?.(dirty, saving)
    return () => report?.(false, false)
  }, [report, dirty, saving])
}
