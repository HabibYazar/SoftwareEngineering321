import { t } from '../i18n/language'
import { useCallback, useId, useState, type FormEvent } from 'react'
import type { AppointmentService, PatientChoice } from '../appointments/model'
import { Button, Icon, TextField } from '../components/ui'
import { useResource } from '../components/useResource'
import { workflowMessage } from '../sprintWorkflows/http'
import { SelectField } from '../sprintWorkflows/ui'
import { validatePatientQuery, type PatientQuery, type SearchMode } from './search/model'
import './patientPicker.css'

// Randevu ve yatış ekranlarının ortak hasta seçimi. Arama ve sonuç alanları hep aynı satırdadır;
// hata ve sonuç metinleri kendi alanının altında durur, diğer alanların hizasını bozmaz.
export function PatientPicker({ service, disabled, selected, onSelect }: {
  service: Pick<AppointmentService, 'patients'>; disabled: boolean; selected: PatientChoice | null; onSelect: (patient: PatientChoice | null) => void
}) {
  const statusId = useId()
  const [mode, setMode] = useState<SearchMode>('name')
  const [text, setText] = useState('')
  const [error, setError] = useState('')
  const [query, setQuery] = useState<PatientQuery | null>(null)
  const load = useCallback((signal: AbortSignal) => service.patients(query!, signal), [service, query])
  const { state, retry } = useResource(query ? load : null)
  const rows = state.status === 'success' ? state.data : []

  function clearSelection() { setQuery(null); setError(''); onSelect(null) }

  function submit(event: FormEvent) {
    event.preventDefault()
    if (disabled) return
    const result = validatePatientQuery(mode, text)
    if ('error' in result) { setError(result.error); return }
    setError('')
    onSelect(null)
    setQuery(result.query)
  }

  const message = state.status === 'loading' ? t('Searching patients…')
    : state.status === 'error' ? workflowMessage(state.error)
    : state.status === 'unavailable' ? t('Search to list matching patients.')
    : rows.length === 0 ? t('No patients match this search.')
    : selected ? t('Selected: {0}.', selected.name) : rows.length === 1 ? t('1 patient found.') : t('{0} patients found.', rows.length)

  return <div className="patient-picker">
    <form className="patient-picker-search" role="search" aria-label={t('Find a patient')} onSubmit={submit} noValidate>
      <SelectField label={t('Search by')} value={mode} disabled={disabled} onChange={event => {
        setMode(event.target.value as SearchMode); setText(''); clearSelection()
      }}><option value="name">{t('Patient name')}</option><option value="nationalId">{t('National ID (T.C. Kimlik No)')}</option></SelectField>
      <TextField label={mode === 'name' ? t('Patient name') : t('National ID (T.C. Kimlik No)')} type="search" error={error} value={text} disabled={disabled}
        inputMode={mode === 'nationalId' ? 'numeric' : undefined} onChange={event => { setText(event.target.value); clearSelection() }} />
      <Button type="submit" variant="secondary" disabled={disabled} loading={state.status === 'loading'}><Icon name="search" /> {t('Search')}</Button>
    </form>
    <div className="patient-picker-result">
      <SelectField label={t('Existing patient')} value={selected?.id ?? ''} disabled={disabled || rows.length === 0} aria-describedby={statusId}
        onChange={event => onSelect(rows.find(row => row.id === event.target.value) ?? null)}>
        <option value="">{t('Select a patient')}</option>
        {rows.map(row => <option key={row.id} value={row.id}>{row.details ? row.name + ' · ' + row.details : row.name}</option>)}
      </SelectField>
      <span id={statusId} className={state.status === 'error' ? 'field-error' : 'field-hint'} role="status">{message}
        {state.status === 'error' && <> <button type="button" className="link-button" onClick={retry}>{t('Try again')}</button></>}</span>
    </div>
  </div>
}
