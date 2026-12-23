import { t } from '../i18n/language'
import { useCallback, useState, type FormEvent } from 'react'
import { useFeedback } from '../components/FeedbackProvider'
import { useResource } from '../components/useResource'
import { Alert, Button, Card, TextField } from '../components/ui'
import { Resource, SelectField, TextArea, useAction } from '../sprintWorkflows/ui'
import { allergyTypes, type Allergy, type ClinicalRecordsService, type History, type HistoryInput } from './model'
import { validateHistory, type FieldErrors } from './validation'
import { usePanelDraft, type PanelDraft } from './usePanelDraft'

const categories = { chronicConditions: 'Chronic conditions', previousIllnesses: 'Previous illnesses', surgeries: 'Surgeries' } as const
const keys = Object.keys(categories) as (keyof typeof categories)[]
const labels: Record<Allergy['type'], string> = { DRUG: 'Drug', FOOD: 'Food', OTHER: 'Other' }

export function MedicalHistoryPanel({ service, patientId, canEdit, demo, onDraft }: {
  service: ClinicalRecordsService; patientId: string; canEdit: boolean; demo: boolean; onDraft?: PanelDraft
}) {
  const load = useCallback((signal: AbortSignal) => service.history(patientId, signal), [service, patientId])
  const history = useResource(load)
  return <Card><h2>{t('Medical history and allergies')}</h2>
    <Resource resource={history} loading={t('Loading medical history…')}>{initial =>
      <HistoryEditor key={initial.patientId} initial={initial} service={service} canEdit={canEdit} demo={demo} reload={history.retry} onDraft={onDraft} />}</Resource>
  </Card>
}

function HistoryEditor({ initial, service, canEdit, demo, reload, onDraft }: {
  initial: History; service: ClinicalRecordsService; canEdit: boolean; demo: boolean; reload: () => void; onDraft?: PanelDraft
}) {
  const [record, setRecord] = useState(initial)
  const [allergies, setAllergies] = useState<Allergy[]>(initial.allergies)
  const [entries, setEntries] = useState(() => Object.fromEntries(keys.map(key => [key, initial[key].join('\n')])) as Record<typeof keys[number], string>)
  const [editing, setEditing] = useState(false)
  const [fields, setFields] = useState<FieldErrors>({})
  const action = useAction()
  const { confirm } = useFeedback()
  const dirty = editing && (allergies !== record.allergies || keys.some(key => entries[key] !== record[key].join('\n')))
  usePanelDraft(onDraft, dirty, action.busy)

  function edit() {
    setAllergies(record.allergies)
    setEntries({ chronicConditions: record.chronicConditions.join('\n'), previousIllnesses: record.previousIllnesses.join('\n'), surgeries: record.surgeries.join('\n') })
    setFields({}); setEditing(true); action.clear()
  }

  function changeAllergy(index: number, update: Partial<Allergy>) {
    setAllergies(previous => previous.map((item, position) => position === index ? { ...item, ...update } : item))
    setFields({}); action.clear()
  }

  function save(event: FormEvent) {
    event.preventDefault()
    const lines = (value: string) => value.split(/\r?\n/).map(line => line.trim()).filter(Boolean)
    const input: HistoryInput = { chronicConditions: lines(entries.chronicConditions), previousIllnesses: lines(entries.previousIllnesses),
      surgeries: lines(entries.surgeries), allergies: allergies.map(item => ({
        ...item, substance: item.substance.trim(), notes: item.notes?.trim() || undefined,
      })), version: record.version }
    const errors = validateHistory(input)
    setFields(errors)
    if (Object.values(errors).some(Boolean)) return
    void action.run(signal => service.saveHistory(record.patientId, input, signal), saved => {
      setRecord(saved); setEditing(false)
      return demo ? t('Demo: Medical history saved.') : t('Medical history saved.')
    })
  }

  return <div className="sprint-stack">
    {/* Kayıt yoksa alerji olmadığı sonucuna varılmaz. İlaç alerjileri en üstte görünür. */}
    {record.hasAllergies ? <Alert tone="warning"><strong>{record.hasDrugAllergies ? t('Drug allergy warning') : t('Allergy warning')}</strong>
      <ul className="clinical-allergies">{[...record.allergies].sort((a, b) => Number(b.type === 'DRUG') - Number(a.type === 'DRUG')).map(item =>
        <li key={item.type + item.substance}><span className="status-chip">{t(labels[item.type])}</span>
          <div><strong>{item.substance}</strong>{item.notes && <p>{item.notes}</p>}</div></li>)}</ul>
    </Alert> : <Alert>{record.lastUpdatedAt ? t('No allergies were recorded.') : t('Allergy status is unknown. Medical history has not been recorded.')}</Alert>}
    {!editing ? <>
      <div className="assignment-grid clinical-facts">{keys.map(key => <div key={key}><h3>{t(categories[key])}</h3>
        {record[key].length ? <ul>{record[key].map(item => <li key={item}>{item}</li>)}</ul> : <p className="muted">{t('No entries recorded.')}</p>}
      </div>)}</div>
      {canEdit && <div><Button variant="secondary" onClick={edit}>{t('Edit medical history')}</Button></div>}
    </> : <form className="sprint-stack" onSubmit={save} noValidate>
      {keys.map(key => <TextArea key={key} label={t(categories[key])} hint={t('Enter one item per line.')} rows={3} value={entries[key]}
        disabled={action.busy} error={fields[key] || action.fieldError(key)} onChange={event => {
          setEntries({ ...entries, [key]: event.target.value }); setFields({}); action.clear()
        }} />)}
      <div className="assignment-grid">{allergies.map((item, index) => {
        const field = 'allergies[' + index + ']'
        return <fieldset key={index} className="sprint-stack" disabled={action.busy}><legend>{t('Allergy {0}', index + 1)}</legend>
          <SelectField label={t('Type')} value={item.type} error={fields[field + '.type'] || action.fieldError(field + '.type')}
            onChange={event => changeAllergy(index, { type: event.target.value as Allergy['type'] })}>
            {allergyTypes.map(type => <option key={type} value={type}>{t(labels[type])}</option>)}
          </SelectField>
          <TextField label={t('Substance')} required maxLength={200} value={item.substance} error={fields[field + '.substance'] || action.fieldError(field + '.substance')}
            onChange={event => changeAllergy(index, { substance: event.target.value })} />
          <TextField label={t('Allergy notes')} maxLength={1000} value={item.notes ?? ''} error={fields[field + '.notes'] || action.fieldError(field + '.notes')}
            onChange={event => changeAllergy(index, { notes: event.target.value })} />
          <Button variant="secondary" onClick={() => { setAllergies(allergies.filter((_, position) => position !== index)); setFields({}); action.clear() }}>{t('Remove allergy')}</Button>
        </fieldset>
      })}</div>
      {(fields.allergies || action.fieldError('allergies')) && <p className="field-error" role="alert">{fields.allergies || action.fieldError('allergies')}</p>}
      <div className="admin-actions">
        <Button variant="secondary" disabled={action.busy || allergies.length >= 200} onClick={() => setAllergies([...allergies, { type: 'DRUG', substance: '' }])}>{t('Add allergy')}</Button>
        <Button type="submit" disabled={action.busy} loading={action.busy}>{t('Save medical history')}</Button>
        <Button variant="secondary" disabled={action.busy} onClick={() => { setEditing(false); action.clear() }}>{t('Discard history edits')}</Button>
        {action.error?.code === 'CONCURRENT_UPDATE' && <Button variant="secondary" onClick={() => {
          confirm({ title: t('Reload medical history?'), description: t('Your unsaved history edits will be discarded.'),
            action: t('Reload history'), danger: true }, reload)
        }}>{t('Reload latest history')}</Button>}
      </div>
    </form>}
  </div>
}
