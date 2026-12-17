import { useCallback, useState, type FormEvent } from 'react'
import { useResource } from '../../components/useResource'
import { Alert, Button, Card, TextField } from '../../components/ui'
import { workingDays, workingHoursError, type WorkingHours, type WorkingHoursService } from '../../sprintWorkflows/model'
import { Resource, SelectField, useAction, WorkflowPage } from '../../sprintWorkflows/ui'

const blank: WorkingHours = { day: 'Monday', start: '09:00', end: '17:00' }

export function WorkingHoursPage({ service, demo }: { service: WorkingHoursService | null; demo: boolean }) {
  return <WorkflowPage title="Doctor working hours" description="Set the weekly hours used to offer appointment slots." demo={demo}>
    {service ? <DoctorHours service={service} demo={demo} /> : <Alert>Working-hours administration is unavailable in this release. Booking uses the backend’s seeded schedules.</Alert>}
  </WorkflowPage>
}

function DoctorHours({ service, demo }: { service: WorkingHoursService; demo: boolean }) {
  const [clinician, setClinician] = useState('')
  const [saving, setSaving] = useState(false)
  const getDoctors = useCallback((signal: AbortSignal) => service.doctors(signal), [service])
  const doctors = useResource(getDoctors)
  const load = useCallback((signal: AbortSignal) => service.list(clinician, signal), [service, clinician])
  const hours = useResource(clinician ? load : null)

  return <Card className="sprint-stack"><h2>Weekly schedule</h2>
    <Resource resource={doctors} loading="Loading doctors…">{list => list.length
      ? <SelectField label="Doctor" value={clinician} disabled={saving} onChange={event => setClinician(event.target.value)}>
        <option value="">Select a doctor</option>{list.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}
      </SelectField> : <p role="status">No doctors are available.</p>}</Resource>
    <Resource resource={hours} loading="Loading working hours…">{ranges =>
      <HoursEditor key={clinician} initial={ranges} demo={demo} save={async (next, signal) => {
        setSaving(true)
        try { await service.save(clinician, next, signal) }
        finally { setSaving(false) }
      }} />}</Resource>
  </Card>
}

function HoursEditor({ initial, save, demo }: {
  initial: WorkingHours[]; save: (ranges: WorkingHours[], signal: AbortSignal) => Promise<void>; demo: boolean
}) {
  const [ranges, setRanges] = useState(initial)
  const [saved, setSaved] = useState(initial)
  const [error, setError] = useState('')
  const action = useAction()

  function change(index: number, update: Partial<WorkingHours>) {
    setRanges(previous => previous.map((range, position) => position === index ? { ...range, ...update } : range))
    setError(''); action.clear()
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    const problem = workingHoursError(ranges)
    setError(problem)
    if (problem) return
    void action.run(signal => save(ranges, signal), () => {
      setSaved(ranges)
      return (demo ? 'Demo: ' : '') + 'Working hours saved and applied to appointment availability.'
    })
  }

  return <form className="sprint-stack" onSubmit={submit} noValidate>
    <details><summary>View saved schedule</summary>
      {saved.length > 0 ? <ul>{[...saved].sort((a, b) => workingDays.indexOf(a.day) - workingDays.indexOf(b.day) || a.start.localeCompare(b.start))
        .map(range => <li key={range.day + range.start}>{range.day} · {range.start}–{range.end}</li>)}</ul>
        : <p>No hours saved. This doctor has no bookable {demo ? 'demo slots' : 'slots'}.</p>}
    </details>
    <div className="assignment-grid">{ranges.map((range, index) => <fieldset key={index} className="sprint-stack" disabled={action.busy}>
      <legend>Time range {index + 1}</legend>
      <SelectField label="Working day" value={range.day} onChange={event => change(index, { day: event.target.value as WorkingHours['day'] })}>
        {workingDays.map(day => <option key={day}>{day}</option>)}
      </SelectField>
      <TextField label="Start time" type="time" step={900} required value={range.start} onChange={event => change(index, { start: event.target.value })} />
      <TextField label="End time" type="time" step={900} required value={range.end} onChange={event => change(index, { end: event.target.value })} />
      <Button variant="secondary" onClick={() => {
        setRanges(ranges.filter((_, position) => index !== position)); setError(''); action.clear()
      }}>Remove time range</Button>
    </fieldset>)}</div>
    {error && <Alert tone="error">{error}</Alert>}
    <div className="admin-actions">
      <Button variant="secondary" disabled={action.busy} onClick={() => { setRanges([...ranges, { ...blank }]); setError(''); action.clear() }}>Add time range</Button>
      <Button type="submit" disabled={action.busy || ranges === saved} loading={action.busy}>Save working hours</Button>
      <Button variant="tertiary" disabled={action.busy || ranges === saved} onClick={() => { setRanges(saved); setError(''); action.clear() }}>Discard changes</Button>
    </div>
  </form>
}
