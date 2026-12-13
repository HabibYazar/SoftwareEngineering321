import { useCallback, useState } from 'react'
import { formatHospitalDate, statusLabel } from '../appointments/model'
import type { ClinicalNote, ClinicalRecordsService } from '../clinicalRecords/model'
import { useResource } from '../components/useResource'
import { Button, Card } from '../components/ui'
import { WorkflowError } from '../sprintWorkflows/http'
import type { PastExamination } from '../sprintWorkflows/model'
import { Resource } from '../sprintWorkflows/ui'

type HistoryProps = {
  patientId: string; clinical: Pick<ClinicalRecordsService, 'note'>
}
type HistorySource = { previous(patientId: string, signal: AbortSignal): Promise<PastExamination[]> }

export function PatientExaminationHistory({ service, patientId, clinical }: HistoryProps & { service: HistorySource }) {
  const load = useCallback((signal: AbortSignal) => service.previous(patientId, signal), [service, patientId])
  const history = useResource(load)
  return <PreviousExaminations history={history} clinical={clinical} patientId={patientId} />
}

export function PreviousExaminations({ history, clinical, patientId, refreshDisabled }: HistoryProps & {
  history: ReturnType<typeof useResource<PastExamination[]>>; refreshDisabled?: boolean
}) {
  return <Card className="sprint-stack"><div className="admin-heading-row"><h2>Previous examinations</h2>
    <Button variant="secondary" disabled={refreshDisabled} onClick={history.retry}>Refresh history</Button></div>
    <Resource resource={history} loading="Loading past examinations…" retryDisabled={refreshDisabled}>{rows =>
      <ExaminationHistoryEntries rows={rows} clinical={clinical} patientId={patientId} />}
    </Resource>
  </Card>
}

export function ExaminationHistoryEntries({ rows, clinical, patientId }: HistoryProps & { rows: PastExamination[] }) {
  const completed = rows.filter(row => row.status === 'COMPLETED')
  return completed.length
    ? completed.map(row => <HistoricalExamination key={row.id} entry={row} clinical={clinical} patientId={patientId} />)
    : <p role="status">No previous examinations for this patient.</p>
}

function HistoricalExamination({ entry, clinical, patientId }: HistoryProps & { entry: PastExamination }) {
  const [open, setOpen] = useState(false)
  const load = useCallback(async (signal: AbortSignal) => {
    const note = await clinical.note(entry.id, patientId, signal)
    if (!note) throw new WorkflowError('The examination note is no longer available. Refresh the history and try again.')
    return note
  }, [clinical, entry.id, patientId])
  const note = useResource(open && entry.hasClinicalNote && !entry.note ? load : null)
  return <details onToggle={event => setOpen(event.currentTarget.open)}>
    <summary><time dateTime={entry.date}>{formatHospitalDate(entry.date)}</time> · {entry.clinicianName} · {entry.diagnosis || 'No diagnosis recorded'}
      {entry.icd10Code && ' (' + entry.icd10Code + ')'} · {statusLabel[entry.status]} · {entry.hasClinicalNote ? 'Note available' : 'No note'}</summary>
    {entry.note ? <HistoricalNote note={entry.note} /> : entry.hasClinicalNote
      ? <Resource resource={note} loading="Loading the examination note…">{data => <HistoricalNote note={data} />}</Resource>
      : <p>No examination note recorded.</p>}
  </details>
}

export function HistoricalNote({ note }: { note: ClinicalNote }) {
  return <dl className="sprint-multiline"><dt>Complaint</dt><dd>{note.complaint}</dd><dt>Findings</dt><dd>{note.findings}</dd>
    <dt>Diagnosis</dt><dd>{note.diagnosis}{note.icd10Code && ' (' + note.icd10Code + ')'}</dd></dl>
}
