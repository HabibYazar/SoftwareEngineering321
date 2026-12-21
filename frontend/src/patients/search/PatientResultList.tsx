import { t } from '../../i18n'
import { hasPermission } from '../../auth/permissions'
import { patientEditPath, patientViewPath } from '../../auth/routing'
import type { Role } from '../../auth/types'
import { Card, Icon } from '../../components/ui'
import { conditionLabels } from '../formOptions'
import type { PatientSummary } from '../recentPatients'

type SearchRecord = PatientSummary & { nationalId?: string }

// Arama ve geçici listeler aynı kartı kullanır. Kimlik numarası yalnızca arama sonucu onu içeriyorsa gösterilir.
export function PatientResultList({ patients, role }: { patients: SearchRecord[]; role: Role | null }) {
  const canEdit = hasPermission(role, 'editPatients')
  const canView = hasPermission(role, 'viewPatientProfiles')
  const canOpenClinical = canEdit && hasPermission(role, 'viewClinicalHistory')
  const profilePath = canEdit ? patientEditPath : patientViewPath
  const profileLabel = canEdit ? 'Edit profile' : 'View profile'
  return <ul className="grid patient-result-list">
    {patients.map(patient => <li key={patient.id}>
      <Card className="patient-result-card">
        <div className="patient-result-heading">
          <span className="doctor-icon"><Icon name="staff" /></span>
          <div>
            <h3>{patient.firstName} {patient.lastName}</h3>
            <p className="muted">{t("Condition level:")} {t(conditionLabels[patient.conditionLevel])}</p>
          </div>
        </div>
        {patient.nationalId && <p className="muted">{t("T.C. Kimlik No")} <span>{patient.nationalId}</span></p>}
        {canView && <div className="admin-actions">
          <a className="button button--tertiary" href={'#' + profilePath(patient.id)}
            aria-label={profileLabel + ': ' + patient.firstName + ' ' + patient.lastName}>{t(profileLabel)} <Icon name="arrow" /></a>
          {canOpenClinical && <a className="button button--secondary" href={'#' + patientViewPath(patient.id)}
            aria-label={t('Clinical records: ' + patient.firstName + ' ' + patient.lastName)}>{t("Clinical records")}</a>}
        </div>}
      </Card>
    </li>)}
  </ul>
}
