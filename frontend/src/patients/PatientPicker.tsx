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

  const message = state.status === 'loading' ? 'Searching patients…'
    : state.status === 'error' ? workflowMessage(state.error)
    : state.status === 'unavailable' ? 'Search to list matching patients.'
    : rows.length === 0 ? 'No patients match this search.'
    : selected ? 'Selected: ' + selected.name + '.' : rows.length === 1 ? '1 patient found.' : rows.length + ' patients found.'

  return <div className="patient-picker">
    <form className="patient-picker-search" role="search" aria-label="Find a patient" onSubmit={submit} noValidate>
      <SelectField label="Search by" value={mode} disabled={disabled} onChange={event => {
        setMode(event.target.value as SearchMode); setText(''); clearSelection()
      }}><option value="name">Patient name</option><option value="nationalId">National ID</option></SelectField>
      <TextField label={mode === 'name' ? 'Patient name' : 'National ID'} type="search" error={error} value={text} disabled={disabled}
        inputMode={mode === 'nationalId' ? 'numeric' : undefined} onChange={event => { setText(event.target.value); clearSelection() }} />
      <Button type="submit" variant="secondary" disabled={disabled} loading={state.status === 'loading'}><Icon name="search" /> Search</Button>
    </form>
    <div className="patient-picker-result">
      <SelectField label="Existing patient" value={selected?.id ?? ''} disabled={disabled || rows.length === 0} aria-describedby={statusId}
        onChange={event => onSelect(rows.find(row => row.id === event.target.value) ?? null)}>
        <option value="">Select a patient</option>
        {rows.map(row => <option key={row.id} value={row.id}>{row.details ? row.name + ' · ' + row.details : row.name}</option>)}
      </SelectField>
      <span id={statusId} className={state.status === 'error' ? 'field-error' : 'field-hint'} role="status">{message}
        {state.status === 'error' && <> <button type="button" className="link-button" onClick={retry}>Try again</button></>}</span>
    </div>
  </div>
}
