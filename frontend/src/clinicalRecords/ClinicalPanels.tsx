import { t } from '../i18n/language'
import { useState } from 'react'
import { Button } from '../components/ui'
import { MedicalHistoryPanel } from './MedicalHistoryPanel'
import { MedicationPanel } from './MedicationPanel'
import { ReportPanel } from './ReportPanel'
import type { ClinicalRecordsService } from './model'
import type { ClinicalPanel, PanelDraft } from './usePanelDraft'

export function ClinicalPanels({ service, patientId, canEdit, demo, demoPdf, reportDraft }: {
  service: ClinicalRecordsService; patientId: string; canEdit: boolean; demo: boolean; demoPdf?: () => File
  reportDraft: Record<ClinicalPanel, PanelDraft>
}) {
  const [medications, setMedications] = useState(false)
  const [reports, setReports] = useState(false)
  const [medicationsOpened, setMedicationsOpened] = useState(false)
  const [reportsOpened, setReportsOpened] = useState(false)
  return <>
    <MedicalHistoryPanel service={service} patientId={patientId} canEdit={canEdit} demo={demo} onDraft={reportDraft.history} />
    <div className="admin-actions">
      <Button variant="secondary" aria-expanded={medications} onClick={() => {
        setMedicationsOpened(true); setMedications(open => !open)
      }}>{medications ? t('Hide medications') : t('Show medications')}</Button>
      <Button variant="secondary" aria-expanded={reports} onClick={() => {
        setReportsOpened(true); setReports(open => !open)
      }}>{reports ? t('Hide medical reports') : t('Show medical reports')}</Button>
    </div>
    {medicationsOpened && <div hidden={!medications}><MedicationPanel service={service} patientId={patientId} canEdit={canEdit} demo={demo}
      onDraft={reportDraft.medications} /></div>}
    {reportsOpened && <div hidden={!reports}><ReportPanel service={service} patientId={patientId} canEdit={canEdit} demo={demo} demoPdf={demoPdf}
      onDraft={reportDraft.reports} /></div>}
  </>
}
