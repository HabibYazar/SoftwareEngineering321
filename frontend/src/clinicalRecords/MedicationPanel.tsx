import { t } from '../i18n/language'
import { useCallback, useState, type FormEvent } from 'react'
import { hospitalDate } from '../appointments/model'
import { DateField } from '../components/DateField'
import { formatDateOnly, isDateOnly } from '../components/dateOnly'
import { useFeedback } from '../components/FeedbackProvider'
import { useResource } from '../components/useResource'
import { Button, Card, TextField } from '../components/ui'
import { Resource, TextArea, useAction } from '../sprintWorkflows/ui'
import type { ClinicalRecordsService, Medication, MedicationInput } from './model'
import { earliestClinicalDate, medicationEndLimit, validateMedication, type FieldErrors } from './validation'
import { usePanelDraft, type PanelDraft } from './usePanelDraft'

export function MedicationPanel({ service, patientId, canEdit, demo, onDraft }: {
  service: ClinicalRecordsService; patientId: string; canEdit: boolean; demo: boolean; onDraft?: PanelDraft
}) {
  const load = useCallback((signal: AbortSignal) => service.medications(patientId, signal), [service, patientId])
  const list = useResource(load)
  const [editing, setEditing] = useState<Medication | null | undefined>()
  return <Card className="sprint-stack medication-panel"><div className="admin-heading-row"><h2 id="medications-heading">{t('Medications')}</h2>
    {canEdit && <Button variant="secondary" disabled={list.state.status !== 'success' || editing !== undefined}
      onClick={() => setEditing(null)}>{t('Add medication')}</Button>}</div>
    <Resource resource={list} loading={t('Loading medications…')}>{rows => rows.length ? <>
      {(['CURRENT', 'PAST'] as const).map(status => {
        const group = rows.filter(item => item.status === status)
        const title = status === 'CURRENT' ? t('Current medications') : t('Past medications')
        return <div key={status}><h3 id={'medications-' + status}>{title}</h3>
          {group.length ? <ul className="clinical-card-list" aria-labelledby={'medications-' + status}>
            {group.map(item => <li key={item.id}><div><strong>{item.name}</strong>{item.dosage && <p>{item.dosage}</p>}
              <p className="muted"><time dateTime={item.startDate}>{formatDateOnly(item.startDate)}</time> {t('to')}{' '}{item.endDate ? <time dateTime={item.endDate}>{formatDateOnly(item.endDate)}</time> : t('ongoing')}</p>
              {item.notes && <p className="sprint-multiline">{item.notes}</p>}</div>
              {canEdit && <Button variant="secondary" disabled={editing !== undefined} aria-label={t('Edit {0}', item.name)}
                onClick={() => setEditing(item)}>{t('Edit')}</Button>}</li>)}
          </ul>
            : <p className="muted">{(status === 'CURRENT' ? t('No current medications recorded.') : t('No past medications recorded.'))}</p>}
        </div>
      })}
    </> : <p role="status">{t('No medications recorded.')}</p>}</Resource>
    {editing !== undefined && <MedicationForm key={editing?.id ?? 'new'} initial={editing} demo={demo} onDraft={onDraft} save={(input, signal) =>
      service.saveMedication(patientId, input, editing ?? undefined, signal)} close={() => setEditing(undefined)}
      saved={() => { setEditing(undefined); list.retry() }}
      reload={() => { setEditing(undefined); list.retry() }} />}
  </Card>
}

function MedicationForm({ initial, save, close, saved, reload, demo, onDraft }: {
  initial: Medication | null; save: (input: MedicationInput, signal: AbortSignal) => Promise<Medication>
  close: () => void; saved: () => void; reload: () => void; demo: boolean; onDraft?: PanelDraft
}) {
  const today = hospitalDate()
  const [draft, setDraft] = useState<MedicationInput>(initial ?? { name: '', startDate: hospitalDate() })
  const [fields, setFields] = useState<FieldErrors>({})
  const action = useAction()
  const { confirm } = useFeedback()
  const original: MedicationInput = initial ?? { name: '', startDate: today }
  const dirty = (Object.keys(draft) as (keyof MedicationInput)[]).some(key => (draft[key] ?? '') !== (original[key] ?? ''))
  usePanelDraft(onDraft, dirty, action.busy)
  function change(key: keyof MedicationInput, value: string) {
    setDraft({ ...draft, [key]: value }); setFields({}); action.clear()
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const input = { name: draft.name.trim(), startDate: draft.startDate, endDate: draft.endDate || undefined,
      dosage: draft.dosage?.trim() || undefined, notes: draft.notes?.trim() || undefined }
    const errors = validateMedication(input)
    if (!draft.endDate && event.currentTarget.querySelector<HTMLInputElement>('[name="endDate"]')?.validity.customError) errors.endDate = t('Enter a valid date.')
    setFields(errors)
    if (Object.values(errors).some(Boolean)) return
    void action.run(signal => save(input, signal), () => { saved(); return (demo ? t('Demo: Medication saved.') : t('Medication saved.')) })
  }

  return <form className="admin-filters" onSubmit={submit} noValidate>
    <TextField label={t('Medication name')} required maxLength={200} value={draft.name} disabled={action.busy}
      error={fields.name || action.fieldError('name')} onChange={event => change('name', event.target.value)} />
    <TextField label={t('Dosage')} maxLength={200} value={draft.dosage ?? ''} disabled={action.busy}
      error={fields.dosage || action.fieldError('dosage')} onChange={event => change('dosage', event.target.value)} />
    <DateField label={t('Start date')} required min={earliestClinicalDate} max={today} today={today} value={draft.startDate} disabled={action.busy}
      error={fields.startDate || action.fieldError('startDate')} onValueChange={value => change('startDate', value)} />
    <DateField name="endDate" label={t('End date')} min={isDateOnly(draft.startDate) ? draft.startDate : undefined} max={medicationEndLimit(today)}
      today={today} value={draft.endDate ?? ''} disabled={action.busy}
      error={fields.endDate || action.fieldError('endDate')} onValueChange={value => change('endDate', value)} />
    <TextArea label={t('Medication notes')} maxLength={1000} value={draft.notes ?? ''} disabled={action.busy}
      error={fields.notes || action.fieldError('notes')} onChange={event => change('notes', event.target.value)} />
    <div className="admin-actions"><Button type="submit" disabled={action.busy} loading={action.busy}>{t('Save medication')}</Button>
      <Button variant="secondary" disabled={action.busy} onClick={close}>{t('Discard medication edits')}</Button>
      {action.error?.code === 'CONCURRENT_UPDATE' && <Button variant="secondary" onClick={() => {
        confirm({ title: t('Reload medications?'), description: t('Your unsaved medication edits will be discarded.'),
          action: t('Reload medications'), danger: true }, reload)
      }}>{t('Reload medications')}</Button>}
    </div>
  </form>
}
