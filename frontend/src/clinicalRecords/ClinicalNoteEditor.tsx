import { t, dateLocale } from '../i18n'
import { useCallback, useLayoutEffect, useState, type FormEvent } from 'react'
import type { ScheduleItem } from '../appointments/model'
import { useResource } from '../components/useResource'
import { Alert, Button, Card } from '../components/ui'
import { useUnsavedPatientForm } from '../patients/useUnsavedPatientForm'
import { WorkflowError } from '../sprintWorkflows/http'
import { Resource, SelectField, TextArea, useAction } from '../sprintWorkflows/ui'
import { hasSavedDiagnosis, isClinicalNoteEditable, type ClinicalNote, type ClinicalRecordsService } from './model'
import { validateNote, type FieldErrors } from './validation'

type Props = {
  row: ScheduleItem; service: ClinicalRecordsService; onDirtyChange: (dirty: boolean) => void; demo: boolean
  onSavingChange: (saving: boolean) => void; transitioning: boolean; canSave: () => boolean
  onSavedDiagnosis?: (encounterId: string, saved: boolean) => void
}
const empty = { complaint: '', findings: '', diagnosis: '', icd10Code: '' }

export function ClinicalNoteEditor(props: Props & { encounterId: string }) {
  const { service, row, encounterId } = props
  const load = useCallback((signal: AbortSignal) => service.note(encounterId, row.patientId, signal), [service, row.patientId, encounterId])
  // Muayene tamamlandığında son kaydedilen notu salt okunur olarak yeniden alırız.
  const note = useResource(load, row.status === 'COMPLETED' ? 1 : 0)
  return <Card><h2>{t("Examination note and diagnosis")}</h2>
    <Resource resource={note} loading="Loading the examination note…">{initial =>
      <NoteForm key={row.status} {...props} initial={initial} />}</Resource>
  </Card>
}

export function NoteForm({ row, encounterId, service, onDirtyChange, onSavingChange, onSavedDiagnosis, demo, initial, transitioning, canSave }:
  Props & { encounterId: string; initial: ClinicalNote | null }) {
  const [baseline, setBaseline] = useState(() => initial ? { ...initial, icd10Code: initial.icd10Code ?? '' } : empty)
  const [draft, setDraft] = useState(baseline)
  const [fields, setFields] = useState<FieldErrors>({})
  const [updated, setUpdated] = useState(initial?.updatedAt)
  const [editable, setEditable] = useState(initial?.editable)
  const action = useAction()
  const readOnly = !isClinicalNoteEditable(row.status, editable)
  const disabled = action.busy || transitioning
  const changed = draft.complaint !== baseline.complaint || draft.findings !== baseline.findings
    || draft.diagnosis !== baseline.diagnosis || draft.icd10Code !== baseline.icd10Code
  const dirty = action.busy || changed
  useUnsavedPatientForm(dirty, onDirtyChange)
  useLayoutEffect(() => () => onSavingChange(false), [onSavingChange])
  const savedDiagnosis = hasSavedDiagnosis({ ...baseline, updatedAt: updated ?? '' })
  useLayoutEffect(() => {
    onSavedDiagnosis?.(encounterId, savedDiagnosis && !readOnly)
    return () => onSavedDiagnosis?.(encounterId, false)
  }, [encounterId, onSavedDiagnosis, readOnly, savedDiagnosis])
  const load = useCallback((signal: AbortSignal) => service.codes(signal), [service])
  const codes = useResource(readOnly ? null : load)
  const catalog = codes.state.status === 'success' ? codes.state.data : []

  function setField(key: keyof typeof empty, value: string) {
    setDraft(current => ({ ...current, [key]: value }))
    setFields({})
    action.clear()
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    if (readOnly || disabled || !changed || !canSave()) return
    const input = { complaint: draft.complaint.trim(), findings: draft.findings.trim(), diagnosis: draft.diagnosis.trim() || undefined,
      icd10Code: draft.icd10Code || undefined }
    // Kaydedilmiş tanı katalogdan çıkarılmışsa kullanıcı kodu temizleyip serbest tanıyı koruyabilir.
    const errors = validateNote(input, catalog.map(item => item.code))
    setFields(errors)
    if (Object.values(errors).some(Boolean)) return
    void action.run(async signal => {
      onSavingChange(true)
      try { return await service.saveNote(encounterId, row.patientId, input, signal) }
      finally { if (!signal.aborted) onSavingChange(false) }
    }, saved => {
      const values = { ...saved, icd10Code: saved.icd10Code ?? '' }
      setBaseline(values); setDraft(values); setUpdated(saved.updatedAt); setEditable(saved.editable)
      return demo ? 'Demo: Examination note saved.' : 'Examination note saved.'
    }, failure => {
      if (failure instanceof WorkflowError && !isClinicalNoteEditable(row.status, editable, failure.code)) setEditable(false)
    })
  }

  if (readOnly && !updated && !changed && !action.error) return <p role="status">{t("No note was recorded for this examination.")}</p>
  return <form className="sprint-stack" onSubmit={submit} noValidate>
    {readOnly && <Alert>{t("This examination note is read-only.")}</Alert>}
    {readOnly && changed && <Alert>{t("Your unsaved edits are still shown. Discard edits to return to the last saved note.")}</Alert>}
    <TextArea label={t("Complaint")} rows={3} maxLength={2000} required value={draft.complaint} readOnly={readOnly} disabled={disabled}
      error={fields.complaint || action.fieldError('complaint')} onChange={event => setField('complaint', event.target.value)} />
    <TextArea label={t("Findings")} rows={4} maxLength={4000} required value={draft.findings} readOnly={readOnly} disabled={disabled}
      error={fields.findings || action.fieldError('findings')} onChange={event => setField('findings', event.target.value)} />
    {!readOnly ? <>
      <Resource resource={codes} loading="Loading ICD-10 codes…">{list =>
        <SelectField label={t("ICD-10 code")} value={draft.icd10Code} disabled={disabled}
          error={fields.icd10Code || action.fieldError('icd10Code')} onChange={event => setField('icd10Code', event.target.value)}>
          <option value="">{t("No code selected")}</option>
          {draft.icd10Code && !list.some(item => item.code === draft.icd10Code) && <option value={draft.icd10Code}>{draft.icd10Code} {t("(unavailable)")}</option>}
          {list.map(item => <option key={item.code} value={item.code}>{item.code} · {item.title}</option>)}
        </SelectField>}</Resource>
      {codes.state.status === 'error' && draft.icd10Code && <Button variant="secondary" disabled={disabled}
        onClick={() => setField('icd10Code', '')}>{t("Clear ICD-10 selection")}</Button>}
    </> : draft.icd10Code && <p>{t("ICD-10 code")} {draft.icd10Code}</p>}
    <TextArea label={t("Diagnosis")} rows={3} maxLength={1000} value={draft.diagnosis} readOnly={readOnly} disabled={disabled}
      hint={t(readOnly ? undefined : 'Enter a diagnosis or select an ICD-10 code.')}
      error={fields.diagnosis || action.fieldError('diagnosis')} onChange={event => setField('diagnosis', event.target.value)} />
    {updated && <p className="muted">{t("Last saved")} <time dateTime={updated}>{t(new Date(updated).toLocaleString(dateLocale(), { timeZone: 'Europe/Istanbul', dateStyle: 'short', timeStyle: 'short' }))}</time> {t("· Türkiye Time (UTC+03:00)")}</p>}
    {(!readOnly || changed) && <div className="admin-actions">
      {!readOnly && <Button type="submit" disabled={disabled || !changed} loading={action.busy}>{t("Save examination note")}</Button>}
      <Button variant="secondary" disabled={disabled || !changed} onClick={() => { setDraft(baseline); setFields({}); action.clear() }}>{t("Discard edits")}</Button></div>}
  </form>
}
