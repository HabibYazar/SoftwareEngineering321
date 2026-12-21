import { t } from '../i18n'
import { useCallback, useState } from 'react'
import { formatHospitalDate, statusLabel, type ScheduleItem } from '../appointments/model'
import type { ClinicalNote, ClinicalRecordsService } from '../clinicalRecords/model'
import { RefreshControl, useRefreshableResource } from '../components/refreshFeedback'
import { useResource } from '../components/useResource'
import { Card } from '../components/ui'
import { ExaminationLaboratory, UnavailableExaminationLaboratory } from '../laboratory/LaboratoryPages'
import { WorkflowError } from '../sprintWorkflows/http'
import type { LaboratoryService, PastExamination } from '../sprintWorkflows/model'
import { Resource } from '../sprintWorkflows/ui'

type HistoryProps = {
  patientId: string; clinical: Pick<ClinicalRecordsService, 'note'>
  laboratory?: LaboratoryService | null; demo?: boolean
}
type HistorySource = { previous(patientId: string, signal: AbortSignal): Promise<PastExamination[]> }

export function PatientExaminationHistory({ service, patientId, clinical, laboratory, demo }: HistoryProps & { service: HistorySource }) {
  const load = useCallback((signal: AbortSignal) => service.previous(patientId, signal), [service, patientId])
  const history = useRefreshableResource(load, 'Examination history', !!demo)
  return <PreviousExaminations history={history} clinical={clinical} patientId={patientId} laboratory={laboratory} demo={demo} />
}

export function PreviousExaminations({ history, clinical, patientId, refreshDisabled, scheduledVisits, laboratory, demo }: HistoryProps & {
  history: ReturnType<typeof useRefreshableResource<PastExamination[]>>; refreshDisabled?: boolean
  scheduledVisits?: ScheduleItem[]
}) {
  return <Card className="sprint-stack"><div className="admin-heading-row"><h2>{t("Previous examinations")}</h2>
    <RefreshControl label={t("Refresh history")} pending={history.state.status === 'loading'} refreshing={history.refreshing}
      lastSuccess={history.lastSuccess} disabled={refreshDisabled} onRefresh={history.refresh} /></div>
    <Resource resource={history.display} loading="Loading past examinations…" retryDisabled={refreshDisabled}>{rows =>
      <ExaminationHistoryEntries rows={rows} clinical={clinical} patientId={patientId} scheduledVisits={scheduledVisits}
        laboratory={laboratory} demo={demo} />}
    </Resource>
  </Card>
}

export function ExaminationHistoryEntries({ rows, clinical, patientId, scheduledVisits, laboratory, demo }: HistoryProps & {
  rows: PastExamination[]; scheduledVisits?: ScheduleItem[]
}) {
  const completed = rows.filter(row => row.status === 'COMPLETED')
  return completed.length
    ? completed.map(row => {
      const visitDate = row.visitDate ?? scheduledVisits?.find(item => item.id === row.appointmentId
        && item.patientId === patientId && item.clinicianId === row.physicianId)?.startsAt
      return <HistoricalExamination key={row.id} entry={row} clinical={clinical} patientId={patientId} visitDate={visitDate}
        laboratory={laboratory} demo={demo} />
    })
    : <p role="status">{t("No previous examinations for this patient.")}</p>
}

const visitTime = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Istanbul', hour: '2-digit', minute: '2-digit' })

function HistoricalExamination({ entry, clinical, patientId, visitDate, laboratory, demo }: HistoryProps & { entry: PastExamination; visitDate?: string }) {
  const [open, setOpen] = useState(false)
  const load = useCallback(async (signal: AbortSignal) => {
    const note = await clinical.note(entry.id, patientId, signal)
    if (!note) throw new WorkflowError('The examination note is no longer available. Refresh the history and try again.')
    return note
  }, [clinical, entry.id, patientId])
  const note = useResource(open && entry.hasClinicalNote && !entry.note ? load : null)
  return <details onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>{visitDate ? <time dateTime={visitDate}>{formatHospitalDate(visitDate)} {visitTime.format(new Date(visitDate))}</time>
      : 'Visit date unavailable'} · {entry.clinicianName} · {t(entry.diagnosis || 'No diagnosis recorded')}
      {entry.icd10Code && ' (' + entry.icd10Code + ')'} · {t(statusLabel[entry.status])} · {t(entry.hasClinicalNote ? 'Note available' : 'No note')}</summary>
    {entry.note ? <HistoricalNote note={entry.note} /> : entry.hasClinicalNote
      ? <Resource resource={note} loading="Loading the examination note…">{data => <HistoricalNote note={data} />}</Resource>
      : <p>{t("No examination note recorded.")}</p>}
    {open && (laboratory ? <ExaminationLaboratory service={laboratory} encounterId={entry.id}
      patientId={patientId} active={false} demo={!!demo} /> : laboratory === null && !demo && <UnavailableExaminationLaboratory />)}
  </details>
}

export function HistoricalNote({ note }: { note: ClinicalNote }) {
  return <dl className="sprint-multiline"><dt>{t("Complaint")}</dt><dd>{note.complaint}</dd><dt>{t("Findings")}</dt><dd>{note.findings}</dd>
    <dt>{t("Diagnosis")}</dt><dd>{note.diagnosis}{note.icd10Code && ' (' + note.icd10Code + ')'}</dd></dl>
}
