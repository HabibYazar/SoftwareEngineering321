import { t } from '../i18n/language'
import { downloadBlob } from '../components/download'
import { useCallback, useRef, useState, type FormEvent } from 'react'
import { hospitalDate } from '../appointments/model'
import { DateField } from '../components/DateField'
import { formatDateOnly } from '../components/dateOnly'
import { useResource } from '../components/useResource'
import { Button, Card, TextField } from '../components/ui'
import { Resource, SelectField, TextArea, useAction } from '../sprintWorkflows/ui'
import { reportTypes, type ClinicalRecordsService, type Report, type ReportInput } from './model'
import { earliestClinicalDate, validateReport, type FieldErrors } from './validation'
import { usePanelDraft, type PanelDraft } from './usePanelDraft'

const labels: Record<ReportInput['type'], string> = { SICK_LEAVE: 'Sick leave', HEALTH: 'Health', OTHER: 'Other' }
const empty = (): ReportInput => ({ type: 'HEALTH', title: '', reportDate: hospitalDate(), content: '' })

export function ReportPanel({ service, patientId, canEdit, demo, demoPdf, onDraft }: {
  service: ClinicalRecordsService; patientId: string; canEdit: boolean; demo: boolean; demoPdf?: () => File; onDraft?: PanelDraft
}) {
  const today = hospitalDate()
  const load = useCallback((signal: AbortSignal) => service.reports(patientId, signal), [service, patientId])
  const reports = useResource(load)
  const [selected, setSelected] = useState<string | null>(null)
  const [draft, setDraft] = useState(empty)
  const [fields, setFields] = useState<FieldErrors>({})
  const [file, setFile] = useState<File>()
  const fileInput = useRef<HTMLInputElement>(null)
  const action = useAction()
  const download = useAction()
  const dirty = Boolean(draft.title || draft.content || file || draft.type !== 'HEALTH' || draft.reportDate !== today)
  usePanelDraft(onDraft, dirty, action.busy)
  const get = useCallback((signal: AbortSignal) => service.report(patientId, selected!, signal), [service, patientId, selected])
  const detail = useResource(selected ? get : null)

  function change<K extends keyof ReportInput>(key: K, value: ReportInput[K]) {
    setDraft({ ...draft, [key]: value }); setFields({}); action.clear()
  }
  function clearFile() {
    setFile(undefined)
    if (fileInput.current) fileInput.current.value = ''
  }
  function submit(event: FormEvent) {
    event.preventDefault()
    const input = { ...draft, title: draft.title.trim(), content: draft.content?.trim() || undefined }
    const errors = validateReport(input, file)
    setFields(errors)
    if (Object.values(errors).some(Boolean)) return
    void action.run(signal => service.saveReport(patientId, input, file, signal), () => {
      setDraft(empty()); clearFile(); reports.retry()
      return demo ? t('Demo: Report saved in this tab.') : t('Medical report saved.')
    })
  }
  function downloadPdf(report: Report) {
    const fileName = report.attachment!.fileName
    void download.run(signal => service.download(patientId, report.id, signal), blob => {
      // PDF uygulamanın origin'inde gösterilmez. Geçici bağlantı yalnızca indirme için kullanılır.
      downloadBlob(blob, fileName)
      return (demo ? t('Demo: PDF download started.') : t('PDF download started.'))
    })
  }

  return <Card className="sprint-stack"><h2 id="reports-heading">{t('Medical reports')}</h2>
    <Resource resource={reports} loading={t('Loading medical reports…')}>{rows => rows.length
      ? <ul className="clinical-card-list" aria-labelledby="reports-heading">
        {rows.map(row => <li key={row.id}><div><strong>{row.title}</strong> <span className="status-chip">{t(labels[row.type])}</span>
          <p className="muted"><time dateTime={row.reportDate}>{formatDateOnly(row.reportDate)}</time> · {row.authorName}</p>
          {row.attachment && <p>{row.attachment.fileName}</p>}</div>
          <Button variant="secondary" aria-label={t('View {0}', row.title)} onClick={() => { setSelected(row.id); download.clear() }}>{t('View report')}</Button>
        </li>)}
      </ul> : <p role="status">{t('No reports recorded.')}</p>}</Resource>
    <Resource resource={detail} loading={t('Loading report details…')}>{report => <div className="sprint-stack">
      <h3>{report.title}</h3>
      {report.content && <p className="sprint-multiline">{report.content}</p>}
      <div className="admin-actions">{report.attachment && <Button variant="secondary" disabled={download.busy}
        onClick={() => downloadPdf(report)}>{t('Download PDF')}</Button>}
      <Button variant="tertiary" onClick={() => { setSelected(null); download.clear() }}>{t('Close report')}</Button></div>
    </div>}</Resource>
    {/* Yazma izni kalkınca yarım kalmış taslak kaybolmaz; kaydetme sunucuda reddedilir. */}
    {(canEdit || dirty) && <><h3>{t('Create a report')}</h3>
    <form className="sprint-stack" onSubmit={submit} noValidate>
      <div className="admin-filters">
        <SelectField label={t('Report type')} value={draft.type} disabled={action.busy} error={fields.type || action.fieldError('type')}
          onChange={event => change('type', event.target.value as ReportInput['type'])}>
          {reportTypes.map(type => <option key={type} value={type}>{t(labels[type])}</option>)}
        </SelectField>
        <TextField label={t('Report title')} required maxLength={200} value={draft.title} disabled={action.busy}
          error={fields.title || action.fieldError('title')} onChange={event => change('title', event.target.value)} />
        <DateField label={t('Report date')} min={earliestClinicalDate} max={today} today={today} required value={draft.reportDate} disabled={action.busy}
          error={fields.reportDate || action.fieldError('reportDate')} onValueChange={value => change('reportDate', value)} />
      </div>
      <TextArea label={t('Report text')} rows={4} maxLength={10000} value={draft.content} disabled={action.busy}
        hint={t('Enter report text or attach a PDF.')} error={fields.content || action.fieldError('content')}
        onChange={event => change('content', event.target.value)} />
      {!demo && <TextField id="report-pdf" label={t('PDF attachment')} type="file" accept=".pdf,application/pdf" disabled={action.busy}
        hint={t('Up to 5 MiB.')} error={fields.file || action.fieldError('file')} onChange={event => {
          fileInput.current = event.currentTarget
          setFile(event.currentTarget.files?.[0]); setFields({}); action.clear()
        }} />}
      <div className="admin-actions">
        {demoPdf && <Button variant="secondary" disabled={action.busy} onClick={() => { setFile(demoPdf()); setFields({}); action.clear() }}>{t('Select synthetic PDF')}</Button>}
        {file && <><span role="status">{t('Selected {0}', file.name)}</span>
          <Button variant="tertiary" disabled={action.busy} onClick={clearFile}>{t('Remove attachment')}</Button></>}
        <Button type="submit" disabled={action.busy} loading={action.busy}>{t('Save report')}</Button>
      </div>
    </form></>}
  </Card>
}
