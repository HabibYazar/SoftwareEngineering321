import { useCallback, useState } from 'react'
import { slotTime, statusLabel, type AppointmentService, type AppointmentStatus, type ScheduleItem } from '../appointments/model'
import { ClinicalNoteEditor } from '../clinicalRecords/ClinicalNoteEditor'
import { MedicalHistoryPanel } from '../clinicalRecords/MedicalHistoryPanel'
import { MedicationPanel } from '../clinicalRecords/MedicationPanel'
import { ReportPanel } from '../clinicalRecords/ReportPanel'
import type { ClinicalRecordsService } from '../clinicalRecords/model'
import { useResource } from '../components/useResource'
import { Alert, Button, Card } from '../components/ui'
import { ExaminationLaboratory } from '../laboratory/LaboratoryPages'
import type { ExaminationService, SprintServices } from '../sprintWorkflows/model'
import { Resource, useAction, WorkflowPage } from '../sprintWorkflows/ui'

export function PhysicianSchedulePage({ services, onDirtyChange, confirmLeave }: {
  services: SprintServices; onDirtyChange: (dirty: boolean) => void; confirmLeave: () => boolean
}) {
  const demo = services.mode === 'demo'
  return <WorkflowPage title="Today’s schedule" description="Review your own appointments and open patient clinical records." demo={demo}>
    {services.appointments
      ? <Schedule service={services.appointments} services={services} onDirtyChange={onDirtyChange} confirmLeave={confirmLeave} />
      : <Alert>The schedule is unavailable with this development sign-in. Enable the sprint demo to use synthetic records.</Alert>}
  </WorkflowPage>
}

function Schedule({ service, services, onDirtyChange, confirmLeave }: {
  service: AppointmentService; services: SprintServices; onDirtyChange: (dirty: boolean) => void; confirmLeave: () => boolean
}) {
  // Boş filtre ile çağrı yapan hekim, sunucuya başka bir hekim kimliği göndermez.
  const load = useCallback((signal: AbortSignal) => service.schedule({}, signal), [service])
  const schedule = useResource(load)
  const [selected, setSelected] = useState<ScheduleItem | null>(null)
  const action = useAction()
  const { examinations, clinical, laboratory, demoPdf } = services
  const demo = services.mode === 'demo'

  function select(row: ScheduleItem | null) {
    if (action.busy || row?.id === selected?.id) return
    if (confirmLeave()) { setSelected(row); action.clear() }
  }

  function transition(row: ScheduleItem) {
    const nextAction = examinationAction(row.status)
    if (!nextAction || !examinations || action.busy || !confirmLeave()) return
    const complete = nextAction === 'complete'
    if (complete && !window.confirm('Complete this examination? The note will become read-only.')) return
    void action.run(() => complete ? examinations.complete(row.id) : examinations.start(row.id), updated => {
      setSelected(updated); schedule.retry()
      return complete ? 'Demo: Examination completed.' : 'Demo: Examination started.'
    })
  }

  return <>
    <Card><div className="admin-heading-row"><h2 id="daily-schedule">Daily appointments</h2>
      <Button variant="secondary" disabled={action.busy} onClick={() => {
        if (confirmLeave()) { setSelected(null); schedule.retry() }
      }}>Refresh schedule</Button>
    </div>
      <Resource resource={schedule} loading="Loading today’s appointments…">{rows => rows.length
        ? <ScheduleTable rows={rows} selectedId={selected?.id} busy={action.busy} onSelect={select} />
        : <p role="status">You have no appointments today.</p>}</Resource>
    </Card>
    {selected && <>
      <Card><div className="admin-heading-row"><h2>{selected.patientName}</h2>
        <Button variant="tertiary" disabled={action.busy} onClick={() => select(null)}>Close record</Button></div>
        <p><time dateTime={selected.startsAt}>{slotTime(selected)}</time> · <strong>{statusLabel[selected.status]}</strong></p>
        {!examinations && <Alert>Starting and completing a real examination is unavailable. The daily schedule does not provide an encounter ID for clinical notes.</Alert>}
        <div className="admin-actions">
          {examinations && <ExaminationActionButton status={selected.status} busy={action.busy} onClick={() => transition(selected)} />}
        </div>
        {action.feedback}
      </Card>
      {clinical && <ClinicalPanels key={selected.id} service={clinical} row={selected} demo={demo} demoPdf={demoPdf} />}
      {clinical && selected.encounterId && <ClinicalNoteEditor key={selected.encounterId} service={clinical} row={selected}
        encounterId={selected.encounterId} onDirtyChange={onDirtyChange} demo={demo} />}
      {laboratory && selected.encounterId
        ? <ExaminationLaboratory key={selected.encounterId} service={laboratory} encounterId={selected.encounterId}
          patientId={selected.patientId} active={selected.status === 'IN_EXAMINATION'} />
        : !demo && <Alert>Laboratory test requests and results are unavailable in this release.</Alert>}
      {examinations ? <PreviousExaminations key={selected.patientId + ':' + selected.status} service={examinations} patientId={selected.patientId} />
        : <Alert>Previous examinations are unavailable. This release has no patient examination history endpoint.</Alert>}
    </>}
  </>
}

export function ScheduleTable({ rows, selectedId, busy, onSelect }: {
  rows: ScheduleItem[]; selectedId?: string; busy: boolean; onSelect: (row: ScheduleItem) => void
}) {
  return <div className="table-scroll" role="region" aria-labelledby="daily-schedule" tabIndex={0}>
    <table className="data-table physician-schedule-table"><thead><tr><th scope="col">Patient</th><th scope="col">Hospital time</th>
      <th scope="col">Status</th><th scope="col">Action</th></tr></thead>
      <tbody>{rows.map(row => <tr key={row.id} className={row.status === 'CANCELLED' ? 'physician-schedule-cancelled' : undefined}>
        <th scope="row">{row.patientName}</th>
        <td><time dateTime={row.startsAt}>{slotTime(row)}</time></td>
        <td>{row.status === 'CANCELLED' ? <span className="status-chip">{statusLabel[row.status]}</span> : statusLabel[row.status]}</td>
        <td><Button variant="secondary" disabled={busy || selectedId === row.id}
          aria-label={'Open clinical record for ' + row.patientName} onClick={() => onSelect(row)}>Open record</Button></td>
      </tr>)}</tbody></table>
  </div>
}

function examinationAction(status: AppointmentStatus) {
  if (status === 'SCHEDULED' || status === 'WAITING') return 'start'
  if (status === 'IN_EXAMINATION') return 'complete'
}

export function ExaminationActionButton({ status, busy, onClick }: { status: AppointmentStatus; busy: boolean; onClick: () => void }) {
  const action = examinationAction(status)
  return action ? <Button disabled={busy} loading={busy} onClick={onClick}>
    {action === 'start' ? 'Start examination' : 'Complete examination'}
  </Button> : null
}

function ClinicalPanels({ service, row, demo, demoPdf }: {
  service: ClinicalRecordsService; row: ScheduleItem; demo: boolean; demoPdf?: () => File
}) {
  const [medications, setMedications] = useState(false)
  const [reports, setReports] = useState(false)
  return <>
    <MedicalHistoryPanel service={service} patientId={row.patientId} demo={demo} />
    <div className="admin-actions">
      <Button variant="secondary" aria-expanded={medications} onClick={() => setMedications(!medications)}>{medications ? 'Hide medications' : 'Show medications'}</Button>
      <Button variant="secondary" aria-expanded={reports} onClick={() => setReports(!reports)}>{reports ? 'Hide medical reports' : 'Show medical reports'}</Button>
    </div>
    {medications && <MedicationPanel service={service} patientId={row.patientId} demo={demo} />}
    {reports && <ReportPanel service={service} patientId={row.patientId} demo={demo} demoPdf={demoPdf} />}
  </>
}

function PreviousExaminations({ service, patientId }: { service: ExaminationService; patientId: string }) {
  const load = useCallback((signal: AbortSignal) => service.previous(patientId, signal), [service, patientId])
  const history = useResource(load)
  return <Card className="sprint-stack"><div className="admin-heading-row"><h2>Previous examinations</h2>
    <Button variant="secondary" onClick={history.retry}>Refresh history</Button></div>
    <Resource resource={history} loading="Loading past examinations…">{rows => rows.length
      ? rows.map(row => <details key={row.id}><summary>{row.date.slice(0, 10)} · {row.clinicianName} · {row.note?.diagnosis || 'No diagnosis recorded'}</summary>
        {row.note ? <dl className="sprint-multiline"><dt>Complaint</dt><dd>{row.note.complaint}</dd><dt>Findings</dt><dd>{row.note.findings}</dd>
          <dt>Diagnosis</dt><dd>{row.note.diagnosis}{row.note.icd10Code && ' (' + row.note.icd10Code + ')'}</dd></dl>
          : <p>No examination note recorded.</p>}
      </details>) : <p role="status">No previous examinations for this patient.</p>}</Resource>
  </Card>
}
